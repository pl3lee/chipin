package observability

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"os"
	"strconv"
	"strings"

	"github.com/pl3lee/chipin/api/internal/config"
	"go.opentelemetry.io/contrib/bridges/otelslog"
	"go.opentelemetry.io/contrib/instrumentation/runtime"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
)

const defaultServiceName = "chipin-api"

const (
	InternalErrorMessage = "internal error"
	PanicMessage         = "panic"
)

type Shutdown func(context.Context) error

func Setup(ctx context.Context, cfg config.Config) (Shutdown, error) {
	stdoutHandler := newHTTPMethodGuardHandler(slog.NewJSONHandler(os.Stdout, nil))
	logsEndpoint := strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT"))
	logsEnabled := cfg.TelemetryLogs && logsEndpoint != ""
	provider := strings.ToLower(strings.TrimSpace(cfg.TelemetryProvider))
	signalEvents := provider == "otlp" && cfg.TelemetryEvents
	signalErrors := provider == "otlp" && cfg.TelemetryErrors
	signalsEnabled := (signalEvents || signalErrors) && logsEndpoint != ""

	var traceProvider *sdktrace.TracerProvider
	var meterProvider *sdkmetric.MeterProvider
	var loggerProvider *sdklog.LoggerProvider
	var signalLogger *slog.Logger

	cleanup := func() {
		if loggerProvider != nil {
			_ = loggerProvider.Shutdown(ctx)
		}
		if meterProvider != nil {
			_ = meterProvider.Shutdown(ctx)
		}
		if traceProvider != nil {
			_ = traceProvider.Shutdown(ctx)
		}
	}

	if !cfg.OtelEnabled && !logsEnabled && !signalsEnabled {
		slog.SetDefault(slog.New(stdoutHandler))
		setSignalLogger(nil, false, false)
		return func(context.Context) error { return nil }, nil
	}

	serviceName := getEnv("OTEL_SERVICE_NAME", defaultServiceName)
	environment := strings.TrimSpace(cfg.TelemetryEnvironment)
	if environment == "" {
		environment = "local"
	}
	release := strings.TrimSpace(cfg.TelemetryRelease)
	if release == "" {
		release = "unknown"
	}
	res, err := resource.New(
		ctx,
		resource.WithFromEnv(),
		resource.WithTelemetrySDK(),
		resource.WithAttributes(
			attribute.String("service.name", serviceName),
			attribute.String("deployment.environment.name", environment),
			attribute.String("service.version", release),
		),
	)
	if err != nil {
		return nil, err
	}

	if cfg.OtelEnabled {
		traceExporter, err := otlptracehttp.New(ctx)
		if err != nil {
			return nil, err
		}
		traceProvider = sdktrace.NewTracerProvider(
			sdktrace.WithBatcher(traceExporter),
			sdktrace.WithResource(res),
			sdktrace.WithSampler(traceSamplerFromEnv()),
		)
		otel.SetTracerProvider(traceProvider)

		metricExporter, err := otlpmetrichttp.New(ctx)
		if err != nil {
			cleanup()
			return nil, err
		}
		meterProvider = sdkmetric.NewMeterProvider(
			sdkmetric.WithReader(sdkmetric.NewPeriodicReader(metricExporter)),
			sdkmetric.WithResource(res),
		)
		otel.SetMeterProvider(meterProvider)

		if err := runtime.Start(runtime.WithMeterProvider(meterProvider)); err != nil {
			cleanup()
			return nil, err
		}
	}

	handlers := []slog.Handler{stdoutHandler}

	if logsEnabled || signalsEnabled {
		logExporter, err := otlploghttp.New(ctx, otlploghttp.WithHeaders(parseOTLPLogHeaders(os.Getenv("OTEL_EXPORTER_OTLP_LOGS_HEADERS"))))
		if err != nil {
			cleanup()
			return nil, err
		}
		loggerProvider = sdklog.NewLoggerProvider(
			sdklog.WithProcessor(sdklog.NewBatchProcessor(logExporter)),
			sdklog.WithResource(res),
		)
		otel.SetLoggerProvider(loggerProvider)

		if signalsEnabled {
			signalLogger = otelslog.NewLogger("chipin-signal", otelslog.WithLoggerProvider(loggerProvider))
			setSignalLogger(signalLogger, signalEvents, signalErrors)
		} else {
			setSignalLogger(nil, false, false)
		}
		if logsEnabled {
			operationalLogger := otelslog.NewLogger(serviceName, otelslog.WithLoggerProvider(loggerProvider))
			handlers = append(handlers, newSafeOperationalHandler(operationalLogger.Handler()))
		}
	} else {
		setSignalLogger(nil, false, false)
	}

	if cfg.OtelEnabled || logsEnabled || signalsEnabled {
		otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(propagation.TraceContext{}, propagation.Baggage{}))
	}

	if len(handlers) == 1 {
		slog.SetDefault(slog.New(handlers[0]))
	} else {
		slog.SetDefault(slog.New(slog.NewMultiHandler(handlers...)))
	}

	return func(shutdownCtx context.Context) error {
		if signalLogger != nil {
			clearSignalLogger(signalLogger)
		}
		var errs []error
		if loggerProvider != nil {
			errs = append(errs, loggerProvider.Shutdown(shutdownCtx))
		}
		if meterProvider != nil {
			errs = append(errs, meterProvider.Shutdown(shutdownCtx))
		}
		if traceProvider != nil {
			errs = append(errs, traceProvider.Shutdown(shutdownCtx))
		}
		return errors.Join(errs...)
	}, nil
}

func traceSamplerFromEnv() sdktrace.Sampler {
	switch os.Getenv("OTEL_TRACES_SAMPLER") {
	case "always_off":
		return sdktrace.NeverSample()
	case "traceidratio":
		return sdktrace.TraceIDRatioBased(traceSampleRatioFromEnv())
	case "parentbased_traceidratio":
		return sdktrace.ParentBased(sdktrace.TraceIDRatioBased(traceSampleRatioFromEnv()))
	case "parentbased_always_off":
		return sdktrace.ParentBased(sdktrace.NeverSample())
	default:
		return sdktrace.ParentBased(sdktrace.AlwaysSample())
	}
}

func traceSampleRatioFromEnv() float64 {
	ratio, err := strconv.ParseFloat(getEnv("OTEL_TRACES_SAMPLER_ARG", "1.0"), 64)
	if err != nil {
		return 1.0
	}
	if ratio < 0 {
		return 0
	}
	if ratio > 1 {
		return 1
	}
	return ratio
}

func getEnv(key string, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func parseOTLPLogHeaders(raw string) map[string]string {
	out := make(map[string]string)
	for _, header := range strings.Split(raw, ",") {
		rawKey, rawValue, found := strings.Cut(header, "=")
		if !found {
			continue
		}
		key := strings.TrimSpace(rawKey)
		if !isValidHeaderKey(key) {
			continue
		}
		value, err := url.PathUnescape(rawValue)
		if err != nil {
			continue
		}
		out[key] = strings.TrimSpace(value)
	}
	return out
}

func isValidHeaderKey(key string) bool {
	if key == "" {
		return false
	}
	for _, r := range key {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
		case strings.ContainsRune("!#$%&'*+-.^_`|~", r):
		default:
			return false
		}
	}
	return true
}
