package shared

import (
	"context"
	"errors"
	"log/slog"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/errlog"
	"github.com/pl3lee/chipin/api/internal/observability"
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

	ErrorKeyInsufficientScope            ErrorKey = "insufficient_scope"
	ErrorKeyAuthorizationRequestNotFound ErrorKey = "authorization_request_not_found"
	ErrorKeyDeviceRequestNotFound        ErrorKey = "device_request_not_found"
	ErrorKeyInvalidClientMetadata        ErrorKey = "invalid_client_metadata"
	ErrorKeyInvalidRedirectURI           ErrorKey = "invalid_redirect_uri"

	ErrorKeyRatesUnavailable  ErrorKey = "rates_unavailable"
	ErrorKeyBalanceNotSettled ErrorKey = "balance_not_settled"
	ErrorKeyGroupNotArchived  ErrorKey = "group_not_archived"
	ErrorKeyInvalidName       ErrorKey = "invalid_name"
	ErrorKeyInvalidConfirm    ErrorKey = "invalid_confirm"
	ErrorKeySessionRequired   ErrorKey = "session_required"
	ErrorKeyInvalidEmail      ErrorKey = "invalid_email"
	ErrorKeyInvalidCurrency   ErrorKey = "invalid_currency"
	ErrorKeyInvalidCode       ErrorKey = "invalid_code"
	ErrorKeyCodeExpired       ErrorKey = "code_expired"
	ErrorKeyEmailUnavailable  ErrorKey = "email_unavailable"
	ErrorKeyCannotReportSelf  ErrorKey = "cannot_report_self"
	ErrorKeyCannotBlock       ErrorKey = "cannot_block"
	ErrorKeyPersonBlocked     ErrorKey = "person_blocked"

	ErrorKeySignupClosed ErrorKey = "signup_closed"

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
	Recovery string   `json:"recovery,omitempty" example:"Fix the file and choose it again. Nothing was imported." doc:"What the person can do next when the problem has a known recovery."`
	Instance string   `json:"instance,omitempty" format:"uri" example:"https://example.com/error-log/abc123" doc:"A URI reference that identifies the specific occurrence of the problem."`
	Key      ErrorKey `json:"key" example:"invalid_request" doc:"Stable machine-readable error key."`
}

func init() {
	huma.NewError = func(status int, detail string, _ ...error) huma.StatusError {
		return newError(status, errorKeyForStatus(status), safeDetail(status, detail))
	}
	huma.NewErrorWithContext = func(ctx huma.Context, status int, detail string, errs ...error) huma.StatusError {
		if status >= http.StatusInternalServerError {
			errlog.LogInternalError(ctx.Context(), joinErrors(errs...))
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

func RequestEntityTooLarge(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusRequestEntityTooLarge, key, detail)
}

func RequestTimeout(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusRequestTimeout, key, detail)
}

func UnprocessableEntity(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusUnprocessableEntity, key, detail)
}

func UnprocessableEntityWithRecovery(key ErrorKey, detail string, recovery string) huma.StatusError {
	model := newError(http.StatusUnprocessableEntity, key, detail)
	model.Recovery = recovery

	return model
}

func ServiceUnavailable(key ErrorKey, detail string) huma.StatusError {
	return newError(http.StatusServiceUnavailable, key, detail)
}

func InternalError(ctx context.Context, err error) huma.StatusError {
	errlog.LogInternalError(ctx, err)
	return newError(http.StatusInternalServerError, ErrorKeyInternalError, internalErrorDetail)
}

// LogPanic records a panic the recovery middleware caught: safe stack frames
// in the log and the stable panic class as an exception report.
func LogPanic(ctx context.Context, recovered any) {
	attrs := []any{"error_class", "panic", "stack", observability.StackFrames()}
	if id := observability.RequestID(ctx); id != "" {
		attrs = append(attrs, "request_id", id)
	}
	slog.ErrorContext(ctx, observability.PanicMessage, attrs...)
	errlog.ReportException(ctx, domainanalytics.ServerError{
		Kind:    domainanalytics.ServerErrorKindPanic,
		Message: "panic",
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
