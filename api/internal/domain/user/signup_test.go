package user

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestParseSignupMode(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		value   string
		want    SignupMode
		wantErr bool
	}{
		{name: "default is open", value: "", want: SignupModeOpen},
		{name: "open", value: "open", want: SignupModeOpen},
		{name: "invited", value: "invited", want: SignupModeInvited},
		{name: "trimmed and case-insensitive", value: "  Invited ", want: SignupModeInvited},
		{name: "unknown mode", value: "closed", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			mode, err := ParseSignupMode(tt.value)
			if tt.wantErr {
				require.ErrorIs(t, err, ErrInvalidSignupMode)
				return
			}

			require.NoError(t, err)
			require.Equal(t, tt.want, mode)
		})
	}
}

func TestParseSignupAllowlist(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		value   string
		want    SignupAllowlist
		wantErr bool
	}{
		{name: "empty", value: "", want: SignupAllowlist{}},
		{name: "blank entries are skipped", value: " , ,", want: SignupAllowlist{}},
		{
			name:  "emails and domains are normalized",
			value: " Someone@Example.com ,@Home.Example.COM, other@example.com",
			want:  SignupAllowlist{"someone@example.com", "@home.example.com", "other@example.com"},
		},
		{name: "email without a domain", value: "someone@", wantErr: true},
		{name: "email without a local part", value: "@", wantErr: true},
		{name: "bare word", value: "example.com", wantErr: true},
		{name: "two at signs", value: "a@b@example.com", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			allowed, err := ParseSignupAllowlist(tt.value)
			if tt.wantErr {
				require.ErrorIs(t, err, ErrInvalidSignupAllowed)
				return
			}

			require.NoError(t, err)
			require.Equal(t, tt.want, allowed)
		})
	}
}

func TestSignupAllowlistAllows(t *testing.T) {
	t.Parallel()

	allowed, err := ParseSignupAllowlist("Grandma@Example.com, @home.example.com")
	require.NoError(t, err)

	tests := []struct {
		email string
		want  bool
	}{
		{email: "grandma@example.com", want: true},
		{email: "GRANDMA@EXAMPLE.COM", want: true},
		{email: " grandma@example.com ", want: true},
		{email: "someone@home.example.com", want: true},
		{email: "someone@sub.home.example.com", want: false},
		{email: "someone@not-home.example.com", want: false},
		{email: "someone@example.com", want: false},
		{email: "", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.email, func(t *testing.T) {
			t.Parallel()
			require.Equal(t, tt.want, allowed.Allows(tt.email))
		})
	}
}

func TestSignupPolicyAllowsNewAccount(t *testing.T) {
	t.Parallel()

	allowed, err := ParseSignupAllowlist("@home.example.com")
	require.NoError(t, err)

	tests := []struct {
		name  string
		mode  SignupMode
		email string
		want  bool
	}{
		{name: "unset mode is open", mode: "", email: "stranger@example.com", want: true},
		{name: "open mode", mode: SignupModeOpen, email: "stranger@example.com", want: true},
		{name: "invited mode allows a listed domain", mode: SignupModeInvited, email: "someone@home.example.com", want: true},
		{name: "invited mode refuses a stranger", mode: SignupModeInvited, email: "stranger@example.com", want: false},
		{name: "invited mode refuses a sign-in without an email", mode: SignupModeInvited, email: "", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			policy := SignupPolicy{Mode: tt.mode, AllowedEmails: allowed}
			require.Equal(t, tt.want, policy.AllowsNewAccount(tt.email))
		})
	}
}
