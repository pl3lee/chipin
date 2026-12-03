package shared

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"

	"github.com/danielgtaylor/huma/v2"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

const internalErrorDetail = "Internal Server Error"

type ErrorKey string

const (
	ErrorKeyInvalidRequest      ErrorKey = "invalid_request"
	ErrorKeyInternalError       ErrorKey = "internal_error"
	ErrorKeyNotFound            ErrorKey = "not_found"
	ErrorKeyMissingCredentials  ErrorKey = "missing_credentials"
	ErrorKeyMultipleCredentials ErrorKey = "multiple_credentials"
	ErrorKeyInvalidCredentials  ErrorKey = "invalid_credentials"
	ErrorKeyTooManyAttempts     ErrorKey = "too_many_attempts"
	ErrorKeyMissingSession      ErrorKey = "missing_session"
	ErrorKeyInvalidSession      ErrorKey = "invalid_session"

	ErrorKeyInvalidName     ErrorKey = "invalid_name"
	ErrorKeyInvalidConfirm  ErrorKey = "invalid_confirm"
	ErrorKeySessionRequired ErrorKey = "session_required"
	ErrorKeyInvalidEmail    ErrorKey = "invalid_email"
	ErrorKeyInvalidCurrency ErrorKey = "invalid_currency"

	ErrorKeyInvalidAPIKeyName ErrorKey = "invalid_api_key_name"
	ErrorKeyAPIKeyNotFound    ErrorKey = "api_key_not_found"

	ErrorKeySignupClosed ErrorKey = "signup_closed"

	ErrorKeyClaimAttemptNotFound ErrorKey = "claim_attempt_not_found"
	ErrorKeyClaimExpired         ErrorKey = "claim_expired"
	ErrorKeyClaimAlreadyInFlight ErrorKey = "claimed_or_in_flight"
	ErrorKeyInvalidUserCode      ErrorKey = "invalid_user_code"
	ErrorKeyUserCodeLocked       ErrorKey = "user_code_locked"
	ErrorKeyAccountMismatch      ErrorKey = "account_mismatch"

	ErrorKeyNotAvailable     ErrorKey = "not_available"
	ErrorKeyIdentityInUse    ErrorKey = "identity_in_use"
	ErrorKeyAlreadyConnected ErrorKey = "already_connected"
	ErrorKeyConnectExpired   ErrorKey = "connect_expired"
	ErrorKeyConnectMismatch  ErrorKey = "connect_mismatch"
	ErrorKeyLastSignInMethod ErrorKey = "last_sign_in_method"
)

type ErrorModel struct {
	Type     string   `json:"type,omitempty" format:"uri" default:"about:blank" example:"https://example.com/errors/example" doc:"A URI reference to human-readable documentation for the error."`
	Title    string   `json:"title,omitempty" example:"Bad Request" doc:"A short, human-readable summary of the problem type. This value should not change between occurrences of the error."`
	Status   int      `json:"status,omitempty" example:"400" doc:"HTTP status code"`
	Detail   string   `json:"detail,omitempty" example:"Property foo is required but is missing." doc:"A human-readable explanation specific to this occurrence of the problem."`
	Instance string   `json:"instance,omitempty" format:"uri" example:"https://example.com/error-log/abc123" doc:"A URI reference that identifies the specific occurrence of the problem."`
	Key      ErrorKey `json:"key" example:"invalid_request" doc:"Stable machine-readable error key."`
}

func init() {
	huma.NewError = func(status int, detail string, _ ...error) huma.StatusError {
		return newError(status, errorKeyForStatus(status), safeDetail(status, detail))
	}
	huma.NewErrorWithContext = func(ctx huma.Context, status int, detail string, errs ...error) huma.StatusError {
		if status >= http.StatusInternalServerError {
			LogInternalError(ctx.Context(), joinErrors(errs...))
		}
		return newError(status, errorKeyForStatus(status), safeDetail(status, detail))
	}
}

func (e *ErrorModel) Error() string {
	return e.Detail
}

func (e *ErrorModel) GetStatus() int {
	return e.Status
}

func (e *ErrorModel) ContentType(contentType string) string {
	if contentType == "application/json" {
		return "application/problem+json"
	}
	if contentType == "application/cbor" {
		return "application/problem+cbor"
	}
	return contentType
}

func BadRequest(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusBadRequest, key, detail)
}

func Unauthorized(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusUnauthorized, key, detail)
}

func NotFound(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusNotFound, key, detail)
}

func TooManyRequests(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusTooManyRequests, key, detail)
}

func Forbidden(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusForbidden, key, detail)
}

func Conflict(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusConflict, key, detail)
}

func Gone(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusGone, key, detail)
}

func UnprocessableEntity(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusUnprocessableEntity, key, detail)
}

func InternalError(ctx context.Context, err error) huma.StatusError {
	LogInternalError(ctx, err)
	return newError(http.StatusInternalServerError, ErrorKeyInternalError, internalErrorDetail)
}

func LogInternalError(ctx context.Context, err error) {
	if err == nil {
		return
	}

	errString := err.Error()
	span := trace.SpanFromContext(ctx)
	span.RecordError(err)
	span.SetStatus(codes.Error, errString)

	slog.ErrorContext(ctx, "internal error", "error", errString)
	ReportException(ctx, domainanalytics.ServerError{
		Kind:    domainanalytics.ServerErrorKindInternal,
		Message: errString,
	})
}

// LogPanic records a panic the recovery middleware caught: the stack in the log,
// the panic message as an exception report.
func LogPanic(ctx context.Context, recovered any) {
	message := fmt.Sprint(recovered)
	slog.ErrorContext(ctx, "panic", "panic", message, "stack", string(debug.Stack()))
	ReportException(ctx, domainanalytics.ServerError{
		Kind:    domainanalytics.ServerErrorKindPanic,
		Message: message,
	})
}

func newError(status int, key ErrorKey, detail string) *ErrorModel {
	if detail == "" {
		detail = http.StatusText(status)
	}

	return &ErrorModel{
		Status: status,
		Title:  http.StatusText(status),
		Detail: detail,
		Key:    key,
	}
}

func errorKeyForStatus(status int) ErrorKey {
	switch status {
	case http.StatusUnauthorized:
		return ErrorKeyInvalidCredentials
	case http.StatusNotFound:
		return ErrorKeyNotFound
	case http.StatusTooManyRequests:
		return ErrorKeyTooManyAttempts
	case http.StatusInternalServerError:
		return ErrorKeyInternalError
	default:
		return ErrorKeyInvalidRequest
	}
}

func safeDetail(status int, detail string) string {
	if status >= http.StatusInternalServerError {
		return internalErrorDetail
	}
	return detail
}

func joinErrors(errs ...error) error {
	filtered := make([]error, 0, len(errs))
	for _, err := range errs {
		if err != nil {
			filtered = append(filtered, err)
		}
	}
	switch len(filtered) {
	case 0:
		return nil
	case 1:
		return filtered[0]
	default:
		return errors.Join(filtered...)
	}
}
