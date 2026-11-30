package user

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestUserIsPlaceholder(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name          string
		googleSubject string
		deletedAt     time.Time
		want          bool
	}{
		{name: "no subject is a placeholder", googleSubject: "", want: true},
		{name: "blank subject is a placeholder", googleSubject: "   ", want: true},
		{name: "google member is not a placeholder", googleSubject: "google-subject"},
		{
			name:      "deleted person is not a placeholder",
			deletedAt: time.Date(2026, 11, 20, 9, 0, 0, 0, time.UTC),
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, tt.want, User{GoogleSubject: tt.googleSubject, DeletedAt: tt.deletedAt}.IsPlaceholder())
		})
	}
}

func TestUserNormalizesInput(t *testing.T) {
	t.Parallel()

	user := User{
		Email:           "  Person@Example.COM ",
		Name:            "  Alex Rivera  ",
		GoogleSubject:   "  google-subject ",
		DefaultCurrency: "",
	}

	require.Equal(t, "person@example.com", user.NormalizedEmail())
	require.Equal(t, "Alex Rivera", user.NormalizedName())
	require.Equal(t, "google-subject", user.NormalizedGoogleSubject())
	require.Equal(t, DefaultCurrency, user.NormalizedDefaultCurrency())
	require.Equal(t, "EUR", User{DefaultCurrency: " eur "}.NormalizedDefaultCurrency())
}

func TestIsValidCurrency(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		value string
		want  bool
	}{
		{name: "usd", value: "USD", want: true},
		{name: "jpy", value: "JPY", want: true},
		{name: "lowercase", value: "usd"},
		{name: "too short", value: "US"},
		{name: "too long", value: "USDX"},
		{name: "digits", value: "U5D"},
		{name: "empty", value: ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, tt.want, IsValidCurrency(tt.value))
		})
	}
}
