package auth

import (
	"context"
	"errors"
	"log/slog"

	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainsignincode "github.com/pl3lee/chipin/api/internal/domain/signincode"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

// emailCodeError returns nil when err is not an email code error.
func emailCodeError(ctx context.Context, err error, invalidCode error) error {
	switch {
	case errors.Is(err, domainperson.ErrInvalidEmail):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidEmail, "email is invalid")
	case errors.Is(err, domainsignincode.ErrTooManyAttempts):
		return sharedapi.TooManyRequests(sharedapi.ErrorKeyTooManyAttempts, "too many sign-in attempts")
	case errors.Is(err, domainsignincode.ErrUnavailable):
		slog.ErrorContext(ctx, "sign-in code email could not be sent", "error", err)
		return sharedapi.ServiceUnavailable(sharedapi.ErrorKeyEmailUnavailable, "email is unavailable")
	case errors.Is(err, domainsignincode.ErrInvalidCode):
		return invalidCode
	case errors.Is(err, domainsignincode.ErrExpired):
		return sharedapi.Gone(sharedapi.ErrorKeyCodeExpired, "sign-in code expired")
	default:
		return nil
	}
}
