package apitest

import (
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
)

func NewHumaHandler(register func(huma.API)) http.Handler {
	router := chi.NewRouter()
	api := humachi.New(router, huma.DefaultConfig("ChipIn API", "0.1.0"))
	register(api)
	return router
}
