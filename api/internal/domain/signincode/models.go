package signincode

import (
	"errors"
	"strings"
)

func NormalizeCode(raw string) string {
	return strings.NewReplacer(" ", "", "-", "").Replace(raw)
}

var (
	ErrTooManyAttempts = errors.New("too many sign-in code attempts")
	ErrUnavailable     = errors.New("sign-in email unavailable")
	ErrInvalidCode     = errors.New("invalid sign-in code")
	ErrExpired         = errors.New("sign-in code expired")
)

type VerifyResult int

const (
	VerifyCorrect VerifyResult = iota
	VerifyWrong
	VerifyExpired
)

type LimitResult int

const (
	LimitAllowed LimitResult = iota
	LimitRefused
)
