package signincode

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"net/mail"
	"strings"

	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainresult "github.com/pl3lee/chipin/api/internal/domain/signincode"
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
	address, err := normalizeMailbox(rawEmail)
	if err != nil {
		return "", err
	}
	allowed, err := s.limits.Allow(ctx, address)
	if err != nil {
		return "", fmt.Errorf("check sign-in code limit: %w", err)
	}
	if allowed != domainresult.LimitAllowed {
		return "", domainresult.ErrTooManyAttempts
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
			return "", fmt.Errorf("send sign-in code: %w", errors.Join(domainresult.ErrUnavailable, err, deleteErr))
		}
		return "", fmt.Errorf("send sign-in code: %w", errors.Join(domainresult.ErrUnavailable, err))
	}
	return address, nil
}

func (s *SignInCodeServiceImpl) Check(ctx context.Context, rawEmail, rawCode string) (string, error) {
	address, err := normalizeMailbox(rawEmail)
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
		return "", domainresult.ErrExpired
	default:
		return "", domainresult.ErrInvalidCode
	}
}

func normalizeMailbox(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	parsed, err := mail.ParseAddress(trimmed)
	if err != nil || parsed.Name != "" || parsed.Address != trimmed {
		return "", domainperson.ErrInvalidEmail
	}
	return strings.ToLower(trimmed), nil
}
