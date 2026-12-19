package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pl3lee/chipin/api/internal/app"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/observability"
	"github.com/redis/go-redis/extra/redisotel/v9"
	"github.com/redis/go-redis/v9"
)

func main() {
	ctx := context.Background()
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	shutdown, err := observability.Setup(ctx, cfg)
	if err != nil {
		log.Fatal(err)
	}

	exitCode := 0
	if err := run(ctx, cfg); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("api stopped", "error", err)
		exitCode = 1
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown observability: %v", err)
		if exitCode == 0 {
			exitCode = 1
		}
	}

	os.Exit(exitCode)
}

// closeAnalytics flushes the queued events on the way out, with a deadline so a
// slow PostHog never holds the process open.
func closeAnalytics(recorder domainanalytics.Recorder, enabled bool) {
	if !enabled {
		return
	}

	closeCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := recorder.Close(closeCtx); err != nil {
		slog.Warn("posthog shutdown flush failed", "error", err)
	}
}

func run(ctx context.Context, cfg config.Config) error {
	poolConfig, err := pgxpool.ParseConfig(cfg.PostgresDSN)
	if err != nil {
		return err
	}
	if cfg.OtelEnabled {
		poolConfig.ConnConfig.Tracer = otelpgx.NewTracer()
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return err
	}
	defer pool.Close()
	if cfg.OtelEnabled {
		if err := otelpgx.RecordStats(pool); err != nil {
			slog.Warn("record postgres stats failed", "error", err)
		}
	}

	redisClient := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPass})
	defer func() { _ = redisClient.Close() }()
	if cfg.OtelEnabled {
		if err := redisotel.InstrumentTracing(redisClient); err != nil {
			slog.Warn("instrument redis tracing failed", "error", err)
		}
		if err := redisotel.InstrumentMetrics(redisClient); err != nil {
			slog.Warn("instrument redis metrics failed", "error", err)
		}
	}

	application, err := app.Build(ctx, cfg, pool, redisClient, app.Options{})
	if err != nil {
		return err
	}
	defer closeAnalytics(application.Analytics, cfg.AnalyticsConfigured())

	workerCtx, stopWorkers := context.WithCancel(ctx)
	defer stopWorkers()
	for _, worker := range application.Workers.All() {
		go worker.Run(workerCtx)
	}

	server := &http.Server{Addr: cfg.AppAddr, Handler: application.Handler, ReadHeaderTimeout: 10 * time.Second}
	serveErr := make(chan error, 1)
	go func() { serveErr <- server.ListenAndServe() }()
	slog.Info("api listening", "addr", cfg.AppAddr)

	// A deploy or a Ctrl-C stops the process with a signal: drain the requests,
	// then let the deferred flush send whatever analytics is still queued.
	signalCtx, stopSignals := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stopSignals()

	select {
	case err := <-serveErr:
		return err
	case <-signalCtx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			return fmt.Errorf("shut down api: %w", err)
		}
		return nil
	}
}
