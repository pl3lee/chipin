package shared

import (
	"context"

	agentauthservice "github.com/pl3lee/chipin/api/internal/service/agent_auth"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

type AuthService interface {
	LoginWithGoogle(ctx context.Context, input authservice.LoginWithGoogleInput) (authservice.LoginWithGoogleOutput, error)
	LoginWithApple(ctx context.Context, input authservice.LoginWithAppleInput) (authservice.LoginWithAppleOutput, error)
	CreateTestSession(ctx context.Context, input authservice.CreateTestSessionInput) (authservice.CreateTestSessionOutput, error)
	CreateAPIKey(ctx context.Context, input authservice.CreateAPIKeyInput) (authservice.CreateAPIKeyOutput, error)
	ListAPIKeys(ctx context.Context, input authservice.ListAPIKeysInput) (authservice.ListAPIKeysOutput, error)
	RevokeAPIKey(ctx context.Context, input authservice.RevokeAPIKeyInput) (authservice.RevokeAPIKeyOutput, error)
	UpdateAPIKeyName(ctx context.Context, input authservice.UpdateAPIKeyNameInput) (authservice.UpdateAPIKeyNameOutput, error)
	Logout(ctx context.Context, input authservice.LogoutInput) (authservice.LogoutOutput, error)
	Authenticate(ctx context.Context, input authservice.AuthenticateInput) (authservice.AuthenticateOutput, error)
	AuthenticateSession(ctx context.Context, input authservice.AuthenticateSessionInput) (authservice.AuthenticateOutput, error)
	UpdateMe(ctx context.Context, input authservice.UpdateMeInput) (authservice.UpdateMeOutput, error)
	CompleteOnboarding(ctx context.Context, input authservice.CompleteOnboardingInput) (authservice.CompleteOnboardingOutput, error)
}

// ReviewSignInService is the App Review password sign-in. It is separate from
// AuthService because it never links or claims a person by address.
type ReviewSignInService interface {
	Login(ctx context.Context, input authservice.ReviewSignInInput) (authservice.ReviewSignInOutput, error)
}

type AgentAuthService interface {
	Register(ctx context.Context, input agentauthservice.RegisterInput) (agentauthservice.RegisterOutput, error)
	StartClaim(ctx context.Context, input agentauthservice.StartClaimInput) (agentauthservice.StartClaimOutput, error)
	ViewClaim(ctx context.Context, input agentauthservice.ViewClaimInput) (agentauthservice.ViewClaimOutput, error)
	CompleteClaim(ctx context.Context, input agentauthservice.CompleteClaimInput) (agentauthservice.CompleteClaimOutput, error)
	PollClaim(ctx context.Context, input agentauthservice.PollClaimInput) (agentauthservice.PollClaimOutput, error)
	RevokeCredential(ctx context.Context, input agentauthservice.RevokeCredentialInput) (agentauthservice.RevokeCredentialOutput, error)
}
