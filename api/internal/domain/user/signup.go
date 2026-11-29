package user

import (
	"fmt"
	"strings"
)

// SignupMode is how a server decides who may create an account, from SIGNUP_MODE.
type SignupMode string

const (
	// SignupModeOpen lets any Google account sign in, which is the default.
	SignupModeOpen SignupMode = "open"
	// SignupModeInvited keeps new accounts to people the server already knows,
	// people who followed an invite link, and the allow list.
	SignupModeInvited SignupMode = "invited"
)

// ParseSignupMode reads SIGNUP_MODE. An empty value means open.
func ParseSignupMode(value string) (SignupMode, error) {
	switch SignupMode(strings.ToLower(strings.TrimSpace(value))) {
	case "", SignupModeOpen:
		return SignupModeOpen, nil
	case SignupModeInvited:
		return SignupModeInvited, nil
	default:
		return "", fmt.Errorf("%w: %q", ErrInvalidSignupMode, value)
	}
}

// Resolved reports the effective mode: an unset mode means open.
func (m SignupMode) Resolved() SignupMode {
	if m == SignupModeInvited {
		return SignupModeInvited
	}

	return SignupModeOpen
}

// SignupAllowlist is SIGNUP_ALLOWED_EMAILS: exact emails and @domain entries,
// lower-cased and trimmed.
type SignupAllowlist []string

// ParseSignupAllowlist reads SIGNUP_ALLOWED_EMAILS: comma-separated exact emails
// and @domain entries, case-insensitive and whitespace-tolerant.
func ParseSignupAllowlist(value string) (SignupAllowlist, error) {
	allowed := make(SignupAllowlist, 0)
	for _, entry := range strings.Split(value, ",") {
		candidate := strings.ToLower(strings.TrimSpace(entry))
		if candidate == "" {
			continue
		}
		if !isSignupAllowEntry(candidate) {
			return nil, fmt.Errorf("%w: %q", ErrInvalidSignupAllowed, candidate)
		}
		allowed = append(allowed, candidate)
	}

	return allowed, nil
}

// Allows reports whether the email is an exact entry or belongs to an @domain
// entry.
func (a SignupAllowlist) Allows(email string) bool {
	normalized := strings.ToLower(strings.TrimSpace(email))
	if normalized == "" {
		return false
	}

	for _, entry := range a {
		if entry == normalized {
			return true
		}
		if strings.HasPrefix(entry, "@") && strings.HasSuffix(normalized, entry) {
			return true
		}
	}

	return false
}

// SignupPolicy is the server's sign-up rule for a sign-in that would create an
// account.
type SignupPolicy struct {
	Mode          SignupMode
	AllowedEmails SignupAllowlist
}

// AllowsNewAccount reports whether a sign-in that would create a new account may
// proceed without an invite. A sign-in that resolves to an existing account or
// to a placeholder never asks.
func (p SignupPolicy) AllowsNewAccount(email string) bool {
	return p.Mode.Resolved() != SignupModeInvited || p.AllowedEmails.Allows(email)
}

func isSignupAllowEntry(entry string) bool {
	if domain, isDomain := strings.CutPrefix(entry, "@"); isDomain {
		return domain != "" && !strings.ContainsAny(domain, "@ \t")
	}

	local, domain, found := strings.Cut(entry, "@")
	return found && local != "" && domain != "" && !strings.ContainsAny(domain, "@ \t")
}
