//go:build integration

package postgres

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/peterldowns/pgtestdb"
	"github.com/peterldowns/pgtestdb/migrators/goosemigrator"
)

func NewPool(t testing.TB) *pgxpool.Pool {
	t.Helper()

	conf := pgtestdb.Config{
		DriverName: "pgx",
		Host:       envOrDefault("TEST_POSTGRES_HOST", "localhost"),
		Port:       envOrDefault("TEST_POSTGRES_PORT", "55432"),
		User:       envOrDefault("TEST_POSTGRES_USER", "chipin"),
		Password:   envOrDefault("TEST_POSTGRES_PASSWORD", "chipin"),
		Database:   envOrDefault("TEST_POSTGRES_DATABASE", "chipin"),
		Options:    envOrDefault("TEST_POSTGRES_OPTIONS", "sslmode=disable"),
	}

	apiRoot := apiRootDir(t)
	migrator := goosemigrator.New("migrations", goosemigrator.WithFS(os.DirFS(apiRoot)))
	testConf := pgtestdb.Custom(t, conf, migrator)
	pool, err := pgxpool.New(context.Background(), testConf.URL())
	if err != nil {
		t.Fatalf("connect to pgtestdb database: %v", err)
	}
	t.Cleanup(func() { pool.Close() })

	return pool
}

func apiRootDir(t testing.TB) string {
	t.Helper()

	_, filename, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("locate postgres test helper")
	}

	return filepath.Clean(filepath.Join(filepath.Dir(filename), "..", "..", ".."))
}

func envOrDefault(key, fallback string) string {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}
	return value
}
