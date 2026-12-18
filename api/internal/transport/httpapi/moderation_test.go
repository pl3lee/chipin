package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/pl3lee/chipin/api/internal/domain/moderation"
)

func TestModerationMiddleware(t *testing.T) {
	for _, test := range []struct {
		name   string
		status int
		input  string
		header string
	}{
		{"saved", http.StatusCreated, "SHIT", "comment, item_name"},
		{"implicit success", 0, "SHIT", "comment, item_name"},
		{"no change", http.StatusCreated, "Café", ""},
		{"failed write", http.StatusUnprocessableEntity, "SHIT", ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			handler := moderationMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				moderation.Mask(r.Context(), moderation.ItemName, test.input)
				moderation.Mask(r.Context(), moderation.Comment, test.input)
				moderation.Mask(r.Context(), moderation.Comment, test.input)
				if test.status != 0 {
					w.WriteHeader(test.status)
				}
				_, _ = w.Write([]byte("result"))
			}))
			recorder := httptest.NewRecorder()
			handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/v1/expenses", nil))
			if got := recorder.Result().Header.Get(moderation.Header); got != test.header {
				t.Errorf("moderation header = %q, want %q", got, test.header)
			}
		})
	}
}
