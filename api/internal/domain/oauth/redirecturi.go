package oauth

import (
	"fmt"
	"net/url"
	"strings"
)

// MaxRedirectURILength is the longest redirect URI a client may register.
const MaxRedirectURILength = 2048

// MaxRedirectURIs is how many redirect URIs one registration may hold.
const MaxRedirectURIs = 10

// refusedRedirectSchemes can never receive an authorization response: they run
// the URI as code in the browser's own context.
var refusedRedirectSchemes = map[string]struct{}{
	"javascript": {},
	"data":       {},
	"file":       {},
	"vbscript":   {},
	"blob":       {},
	"about":      {},
}

// ValidateRedirectURI reports whether a client may name this redirect URI:
// https anywhere, http only on loopback (RFC 8252), or a private-use scheme.
func ValidateRedirectURI(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > MaxRedirectURILength {
		return fmt.Errorf("redirect uri %q: %w", raw, ErrInvalidRedirectURI)
	}

	parsed, err := parseURL(trimmed)
	if err != nil {
		return fmt.Errorf("redirect uri %q: %w", raw, err)
	}
	if parsed.Scheme == "" {
		return fmt.Errorf("redirect uri %q: %w", raw, ErrInvalidRedirectURI)
	}
	if parsed.Fragment != "" {
		return fmt.Errorf("redirect uri %q has a fragment: %w", raw, ErrInvalidRedirectURI)
	}

	scheme := strings.ToLower(parsed.Scheme)
	if _, refused := refusedRedirectSchemes[scheme]; refused {
		return fmt.Errorf("redirect uri scheme %q: %w", scheme, ErrInvalidRedirectURI)
	}

	switch scheme {
	case "https":
		if parsed.Host == "" {
			return fmt.Errorf("redirect uri %q: %w", raw, ErrInvalidRedirectURI)
		}
	case "http":
		if !isLoopbackHTTP(parsed) {
			return fmt.Errorf("redirect uri %q: %w", raw, ErrInvalidRedirectURI)
		}
	default:
		// A private-use scheme: the part after the colon is the app's own path.
		if !strings.Contains(trimmed, ":") || strings.HasSuffix(trimmed, ":") {
			return fmt.Errorf("redirect uri %q: %w", raw, ErrInvalidRedirectURI)
		}
	}

	return nil
}

// RedirectURIMatches reports whether a requested redirect URI is one the client
// registered. https and private-use URIs match exactly; an http loopback URI
// matches whatever port the native app happened to bind.
func RedirectURIMatches(registered []string, requested string) bool {
	for _, candidate := range registered {
		if candidate == requested {
			return true
		}
		if loopbackRedirectMatches(candidate, requested) {
			return true
		}
	}

	return false
}

func loopbackRedirectMatches(registered string, requested string) bool {
	registeredURL, err := parseURL(registered)
	if err != nil {
		return false
	}
	requestedURL, err := parseURL(requested)
	if err != nil {
		return false
	}
	if !isLoopbackHTTP(registeredURL) || !isLoopbackHTTP(requestedURL) {
		return false
	}
	if !strings.EqualFold(registeredURL.Hostname(), requestedURL.Hostname()) {
		return false
	}

	return registeredURL.EscapedPath() == requestedURL.EscapedPath() &&
		registeredURL.RawQuery == requestedURL.RawQuery
}

// isLoopbackHTTP reports whether the URI is http on a loopback host, which is
// the one plain-http redirect a native app may use.
func isLoopbackHTTP(parsed *url.URL) bool {
	if !strings.EqualFold(parsed.Scheme, "http") {
		return false
	}
	if parsed.User != nil || parsed.Host == "" {
		return false
	}

	switch strings.ToLower(parsed.Hostname()) {
	case "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}

func parseURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("parse url: %w", ErrInvalidRedirectURI)
	}

	return parsed, nil
}
