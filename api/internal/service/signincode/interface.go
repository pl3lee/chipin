package signincode

import (
	"context"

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
