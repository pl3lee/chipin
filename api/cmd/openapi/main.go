package main

import (
	"encoding/json"
	"os"
	"path/filepath"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/pl3lee/chipin/api/internal/config"
	httpapi "github.com/pl3lee/chipin/api/internal/transport/httpapi"
)

func main() {
	router := chi.NewRouter()
	app := humachi.New(router, huma.DefaultConfig("ChipIn API", "0.1.0"))
	httpapi.RegisterRoutes(app, config.Config{}, httpapi.Dependencies{})
	if err := os.MkdirAll("openapi", 0o755); err != nil {
		panic(err)
	}
	yamlBytes, err := app.OpenAPI().YAML()
	if err != nil {
		panic(err)
	}
	jsonBytes, err := json.MarshalIndent(app.OpenAPI(), "", "  ")
	if err != nil {
		panic(err)
	}
	if err := os.WriteFile(filepath.Join("openapi", "openapi.yaml"), yamlBytes, 0o644); err != nil {
		panic(err)
	}
	jsonBytes = append(jsonBytes, '\n')
	if err := os.WriteFile(filepath.Join("openapi", "openapi.json"), jsonBytes, 0o644); err != nil {
		panic(err)
	}
}
