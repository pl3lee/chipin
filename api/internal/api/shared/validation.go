package shared

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
	"strings"
	"sync"

	"github.com/go-playground/validator/v10"
	nonstandard "github.com/go-playground/validator/v10/non-standard/validators"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

const maxListLimit = 100

var (
	requestValidatorOnce sync.Once
	requestValidator     *validator.Validate
)

// ValidateStruct applies the apicheck tags on a request struct. Handlers call it
// after authentication so a malformed body cannot reach a service.
func ValidateStruct(value any) error {
	if err := getRequestValidator().Struct(value); err != nil {
		return formatValidationError(err)
	}

	return nil
}

func ValidateVar(field string, value any, rule string) error {
	if err := getRequestValidator().Var(value, rule); err != nil {
		return fmt.Errorf("%s is invalid: %w", field, formatValidationError(err))
	}

	return nil
}

func getRequestValidator() *validator.Validate {
	requestValidatorOnce.Do(func() {
		v := validator.New(validator.WithRequiredStructEnabled())
		v.SetTagName("apicheck")
		v.RegisterTagNameFunc(jsonFieldName)
		v.RegisterAlias("date", "datetime=2006-01-02")
		v.RegisterAlias("uuid_not_nil", "uuid_rfc4122,ne=00000000-0000-0000-0000-000000000000")
		mustRegisterValidation(v, "notblank", nonstandard.NotBlank)
		mustRegisterValidation(v, "currency", validateCurrency)
		mustRegisterValidation(v, "list_limit", validateListLimit)
		requestValidator = v
	})

	return requestValidator
}

func mustRegisterValidation(v *validator.Validate, tag string, fn validator.Func) {
	if err := v.RegisterValidation(tag, fn); err != nil {
		panic(fmt.Sprintf("register validation %s: %v", tag, err))
	}
}

func jsonFieldName(field reflect.StructField) string {
	name := strings.SplitN(field.Tag.Get("json"), ",", 2)[0]
	if name == "-" {
		return ""
	}
	if name != "" {
		return name
	}

	return field.Name
}

func formatValidationError(err error) error {
	var validationErrors validator.ValidationErrors
	if !errors.As(err, &validationErrors) {
		return err
	}

	fields := make([]string, 0, len(validationErrors))
	for _, fieldErr := range validationErrors {
		field := fieldErr.Namespace()
		if field == "" {
			field = fieldErr.Field()
		}
		if _, rest, ok := strings.Cut(field, "."); ok {
			field = rest
		}
		field = strings.TrimPrefix(field, "Body.")
		fields = append(fields, fmt.Sprintf("%s failed %s", field, fieldErr.ActualTag()))
	}

	return fmt.Errorf("validation failed: %s", strings.Join(fields, "; "))
}

func validateCurrency(fl validator.FieldLevel) bool {
	value, ok := fieldString(fl.Field())
	if !ok {
		return false
	}

	_, err := money.ParseCurrency(value)
	return err == nil
}

func validateListLimit(fl validator.FieldLevel) bool {
	value, ok := fieldString(fl.Field())
	if !ok {
		return false
	}

	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return true
	}

	limit, err := strconv.Atoi(trimmed)
	return err == nil && limit >= 1 && limit <= maxListLimit
}

func fieldString(value reflect.Value) (string, bool) {
	for value.Kind() == reflect.Pointer || value.Kind() == reflect.Interface {
		if value.IsNil() {
			return "", false
		}
		value = value.Elem()
	}

	if value.Kind() != reflect.String {
		return "", false
	}

	return value.String(), true
}
