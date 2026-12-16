package signincode

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"

	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainresult "github.com/pl3lee/chipin/api/internal/domain/signincode"
)

var (
	ErrTooManyAttempts = errors.New("too many sign-in code attempts")
	ErrUnavailable     = errors.New("sign-in email unavailable")
	ErrInvalidCode     = errors.New("invalid sign-in code")
	ErrExpired         = errors.New("sign-in code expired")
)

type CodeRepository interface {
	Issue(context.Context, string, string) error
	Verify(context.Context, string, string) (domainresult.VerifyResult, error)
	Delete(context.Context, string) error
}
type Limiter interface {
	Allow(context.Context, string) (domainresult.LimitResult, error)
}
type Gateway interface {
	SendSignInCode(context.Context, string, string) error
}
type SignInCodeServiceImpl struct {
	codes   CodeRepository
	limits  Limiter
	gateway Gateway
}

func NewSignInCodeService(codes CodeRepository, limits Limiter, gateway Gateway) *SignInCodeServiceImpl {
	return &SignInCodeServiceImpl{codes: codes, limits: limits, gateway: gateway}
}

func (s *SignInCodeServiceImpl) Send(ctx context.Context, rawEmail string) (string, error) {
	address, err := domainperson.NormalizeEmail(rawEmail)
	if err != nil {
		return "", err
	}
	allowed, err := s.limits.Allow(ctx, address)
	if err != nil {
		return "", fmt.Errorf("check sign-in code limit: %w", err)
	}
	if allowed != domainresult.LimitAllowed {
		return "", ErrTooManyAttempts
	}
	number, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", fmt.Errorf("generate sign-in code: %w", err)
	}
	code := fmt.Sprintf("%06d", number.Int64())
	if err := s.codes.Issue(ctx, address, code); err != nil {
		return "", fmt.Errorf("issue sign-in code: %w", err)
	}
	if err := s.gateway.SendSignInCode(ctx, address, code); err != nil {
		if deleteErr := s.codes.Delete(ctx, address); deleteErr != nil {
			return "", fmt.Errorf("send sign-in code: %w", errors.Join(ErrUnavailable, err, deleteErr))
		}
		return "", fmt.Errorf("send sign-in code: %w", errors.Join(ErrUnavailable, err))
	}
	return address, nil
}

func (s *SignInCodeServiceImpl) Check(ctx context.Context, rawEmail, rawCode string) (string, error) {
	address, err := domainperson.NormalizeEmail(rawEmail)
	if err != nil {
		return "", err
	}
	code := strings.NewReplacer(" ", "", "-", "").Replace(rawCode)
	result, err := s.codes.Verify(ctx, address, code)
	if err != nil {
		return "", fmt.Errorf("verify sign-in code: %w", err)
	}
	switch result {
	case domainresult.VerifyCorrect:
		return address, nil
	case domainresult.VerifyExpired:
		return "", ErrExpired
	default:
		return "", ErrInvalidCode
	}
}
