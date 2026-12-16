package shared

import (
	"context"

	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

type AuthService interface {
	LoginWithGoogle(ctx context.Context, input authservice.LoginWithGoogleInput) (authservice.LoginWithGoogleOutput, error)
	LoginWithApple(ctx context.Context, input authservice.LoginWithAppleInput) (authservice.LoginWithAppleOutput, error)
	LoginWithEmail(ctx context.Context, input authservice.LoginWithEmailInput) (authservice.LoginOutput, error)
	StartEmailSignIn(ctx context.Context, email string) error
	CreateTestSession(ctx context.Context, input authservice.CreateTestSessionInput) (authservice.CreateTestSessionOutput, error)
	Logout(ctx context.Context, input authservice.LogoutInput) (authservice.LogoutOutput, error)
	Authenticate(ctx context.Context, input authservice.AuthenticateInput) (authservice.AuthenticateOutput, error)
	UpdateMe(ctx context.Context, input authservice.UpdateMeInput) (authservice.UpdateMeOutput, error)
	CompleteOnboarding(ctx context.Context, input authservice.CompleteOnboardingInput) (authservice.CompleteOnboardingOutput, error)
}
