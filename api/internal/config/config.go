package config

import (
	"fmt"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"golang.org/x/crypto/bcrypt"
)

type Config struct {
	AppEnv                    string
	AppAddr                   string
	PublicAppOrigin           string
	PostgresDSN               string
	RedisAddr                 string
	RedisPass                 string
	SessionTTL                time.Duration
	GoogleClientID            string
	GoogleClientSecret        string
	GoogleRedirectURL         string
	GoogleAuthSuccessRedirect string
	GoogleAuthFailureRedirect string
	AppleBaseURL              string
	AppleBundleID             string
	AppleKeyID                string
	ApplePrivateKey           string
	AppleRedirectURL          string
	AppleServicesID           string
	AppleTeamID               string
	UploadDir                 string
	FXBaseURL                 string
	FXFallbackBaseURLs        []string
	OAuthAccessTokenTTL       time.Duration
	OAuthRefreshTokenTTL      time.Duration
	E2EAuthSecret             string
	LocalAuthBypass           bool
	OtelEnabled               bool
	// PostHogProjectToken turns product analytics and error tracking on. Empty
	// means off: nothing is sent and /v1/server announces no analytics.
	PostHogProjectToken string
	PostHogHost         string
	// PushNotifications turns the dispatcher on; PUSH_NOTIFICATIONS=off leaves
	// the pending rows to be skipped as stale.
	PushNotifications         bool
	ExpoPushURL               string
	ExpoAccessToken           string
	SignupMode                domainuser.SignupMode
	SignupAllowedEmails       domainuser.SignupAllowlist
	ReviewAccountEmail        string
	ReviewAccountPasswordHash string
}

// reviewAccountMinBcryptCost is the weakest password hash the App Review
// sign-in accepts.
const reviewAccountMinBcryptCost = 12

func Load() (Config, error) {
	_ = godotenv.Load()

	appEnv := getEnv("APP_ENV", "development")

	localAuthBypass, err := strconv.ParseBool(getEnv("LOCAL_AUTH_BYPASS", "false"))
	if err != nil {
		return Config{}, fmt.Errorf("parse LOCAL_AUTH_BYPASS: %w", err)
	}
	if localAuthBypass && appEnv == "production" {
		return Config{}, fmt.Errorf("LOCAL_AUTH_BYPASS is not allowed when APP_ENV is production")
	}

	sessionTTL, err := time.ParseDuration(getEnv("SESSION_TTL", "168h"))
	if err != nil {
		return Config{}, err
	}

	otelEnabled, err := strconv.ParseBool(getEnv("OTEL_ENABLED", "false"))
	if err != nil {
		return Config{}, err
	}

	oauthAccessTokenTTL, err := time.ParseDuration(getEnv("OAUTH_ACCESS_TOKEN_TTL", "1h"))
	if err != nil {
		return Config{}, fmt.Errorf("parse OAUTH_ACCESS_TOKEN_TTL: %w", err)
	}
	if oauthAccessTokenTTL <= 0 {
		return Config{}, fmt.Errorf("OAUTH_ACCESS_TOKEN_TTL must be positive")
	}

	oauthRefreshTokenTTL, err := time.ParseDuration(getEnv("OAUTH_REFRESH_TOKEN_TTL", "2160h"))
	if err != nil {
		return Config{}, fmt.Errorf("parse OAUTH_REFRESH_TOKEN_TTL: %w", err)
	}
	if oauthRefreshTokenTTL <= 0 {
		return Config{}, fmt.Errorf("OAUTH_REFRESH_TOKEN_TTL must be positive")
	}

	signupMode, err := domainuser.ParseSignupMode(getEnv("SIGNUP_MODE", string(domainuser.SignupModeOpen)))
	if err != nil {
		return Config{}, fmt.Errorf("parse SIGNUP_MODE: %w", err)
	}

	signupAllowedEmails, err := domainuser.ParseSignupAllowlist(getEnv("SIGNUP_ALLOWED_EMAILS", ""))
	if err != nil {
		return Config{}, fmt.Errorf("parse SIGNUP_ALLOWED_EMAILS: %w", err)
	}

	fxFallbackBaseURLs, err := parseBaseURLs("FX_FALLBACK_BASE_URL", getEnvAllowEmpty("FX_FALLBACK_BASE_URL", defaultFXFallbackBaseURLs))
	if err != nil {
		return Config{}, err
	}

	reviewAccountEmail, reviewAccountPasswordHash, err := parseReviewAccount(
		getEnv("REVIEW_ACCOUNT_EMAIL", ""),
		getEnv("REVIEW_ACCOUNT_PASSWORD_HASH", ""),
	)
	if err != nil {
		return Config{}, err
	}

	pushNotifications, err := parseSwitch("PUSH_NOTIFICATIONS", getEnv("PUSH_NOTIFICATIONS", "on"))
	if err != nil {
		return Config{}, err
	}

	postgresDSN := getEnv("DATABASE_URL", "")
	if postgresDSN == "" {
		postgresDSN = fmt.Sprintf(
			"postgres://%s:%s@%s:%s/%s?sslmode=%s",
			getEnv("POSTGRES_USER", "chipin"),
			getEnv("POSTGRES_PASSWORD", "chipin"),
			getEnv("POSTGRES_HOST", "localhost"),
			getEnv("POSTGRES_PORT", "54329"),
			getEnv("POSTGRES_DB", "chipin"),
			getEnv("POSTGRES_SSLMODE", "disable"),
		)
	}

	return Config{
		AppEnv:                    appEnv,
		AppAddr:                   getEnv("APP_ADDR", ":8080"),
		PublicAppOrigin:           getEnv("PUBLIC_APP_ORIGIN", ""),
		PostgresDSN:               postgresDSN,
		RedisAddr:                 getEnv("REDIS_ADDR", "localhost:63799"),
		RedisPass:                 getEnv("REDIS_PASSWORD", ""),
		SessionTTL:                sessionTTL,
		GoogleClientID:            getEnv("GOOGLE_CLIENT_ID", ""),
		GoogleClientSecret:        getEnv("GOOGLE_CLIENT_SECRET", ""),
		GoogleRedirectURL:         getEnv("GOOGLE_REDIRECT_URL", "http://localhost:8080/v1/auth/google/callback"),
		GoogleAuthSuccessRedirect: getEnv("GOOGLE_AUTH_SUCCESS_REDIRECT", "http://localhost:5173/auth/callback"),
		GoogleAuthFailureRedirect: getEnv("GOOGLE_AUTH_FAILURE_REDIRECT", "http://localhost:5173/auth/callback"),
		// Sign in with Apple stays off unless the team, key, private key,
		// services ID and return URL are all set; the bundle ID is the app's.
		AppleBaseURL:              getEnv("APPLE_BASE_URL", "https://appleid.apple.com"),
		AppleBundleID:             getEnv("APPLE_BUNDLE_ID", "app.chipin.mobile"),
		AppleKeyID:                getEnv("APPLE_KEY_ID", ""),
		ApplePrivateKey:           readApplePrivateKey(),
		AppleRedirectURL:          getEnv("APPLE_REDIRECT_URL", ""),
		AppleServicesID:           getEnv("APPLE_SERVICES_ID", ""),
		AppleTeamID:               getEnv("APPLE_TEAM_ID", ""),
		UploadDir:                 getEnv("UPLOAD_DIR", "./data/uploads"),
		FXBaseURL:                 getEnv("FX_BASE_URL", "https://api.frankfurter.dev"),
		FXFallbackBaseURLs:        fxFallbackBaseURLs,
		OAuthAccessTokenTTL:       oauthAccessTokenTTL,
		OAuthRefreshTokenTTL:      oauthRefreshTokenTTL,
		E2EAuthSecret:             getEnv("E2E_AUTH_SECRET", ""),
		LocalAuthBypass:           localAuthBypass,
		OtelEnabled:               otelEnabled,
		PostHogProjectToken:       getEnv("POSTHOG_PROJECT_TOKEN", ""),
		PostHogHost:               getEnv("POSTHOG_HOST", defaultPostHogHost),
		PushNotifications:         pushNotifications,
		ExpoPushURL:               getEnv("EXPO_PUSH_URL", "https://exp.host/--/api/v2/push/send"),
		ExpoAccessToken:           getEnv("EXPO_ACCESS_TOKEN", ""),
		SignupMode:                signupMode,
		SignupAllowedEmails:       signupAllowedEmails,
		ReviewAccountEmail:        reviewAccountEmail,
		ReviewAccountPasswordHash: reviewAccountPasswordHash,
	}, nil
}

// ReviewAccountConfigured reports whether this server offers the App Review
// sign-in. Both settings are needed together.
func (c Config) ReviewAccountConfigured() bool {
	return c.ReviewAccountEmail != "" && c.ReviewAccountPasswordHash != ""
}

// parseReviewAccount reads the App Review sign-in settings: both unset leaves
// the feature off, and one alone, a bad address or a weak hash is an error.
func parseReviewAccount(rawEmail string, rawHash string) (string, string, error) {
	email := strings.TrimSpace(strings.ToLower(rawEmail))
	hash := strings.TrimSpace(rawHash)

	switch {
	case email == "" && hash == "":
		return "", "", nil
	case email == "":
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_EMAIL is required when REVIEW_ACCOUNT_PASSWORD_HASH is set")
	case hash == "":
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_PASSWORD_HASH is required when REVIEW_ACCOUNT_EMAIL is set")
	}

	if !isEmailAddress(email) {
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_EMAIL must be an email address")
	}

	cost, err := bcrypt.Cost([]byte(hash))
	if err != nil {
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_PASSWORD_HASH must be a bcrypt hash: %w", err)
	}
	if cost < reviewAccountMinBcryptCost {
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_PASSWORD_HASH must use a bcrypt cost of at least %d", reviewAccountMinBcryptCost)
	}

	return email, hash, nil
}

// isEmailAddress accepts a bare address a person can be mailed at: no display
// name, one @, a dotted domain. It is the same shape the review account's
// person row stores.
func isEmailAddress(value string) bool {
	parsed, err := mail.ParseAddress(value)
	if err != nil || parsed.Name != "" || parsed.Address != value {
		return false
	}

	local, domain, found := strings.Cut(value, "@")
	if !found || local == "" {
		return false
	}

	dot := strings.LastIndex(domain, ".")
	return dot > 0 && dot < len(domain)-1
}

// AppleSignInConfigured reports whether this server has Sign in with Apple
// settings. Every credential and the return URL are required: a server missing
// one offers Google only. The .p8 key itself is parsed when the Apple gateway
// builds the flow, which refuses it loudly rather than at startup.
func (c Config) AppleSignInConfigured() bool {
	return strings.TrimSpace(c.AppleKeyID) != "" &&
		strings.TrimSpace(c.ApplePrivateKey) != "" &&
		strings.TrimSpace(c.AppleRedirectURL) != "" &&
		strings.TrimSpace(c.AppleServicesID) != "" &&
		strings.TrimSpace(c.AppleTeamID) != ""
}

// defaultPostHogHost is ChipIn's PostHog Cloud region. A self-hosted PostHog
// sets POSTHOG_HOST to its own ingestion host.
const defaultPostHogHost = "https://us.i.posthog.com"

func parseSwitch(key string, raw string) (bool, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", "on", "true", "1":
		return true, nil
	case "off", "false", "0":
		return false, nil
	default:
		return false, fmt.Errorf("%s must be on or off", key)
	}
}

// AnalyticsConfigured reports whether this server sends product analytics and
// error reports. The project token is the one switch: without it every client
// is told analytics is off and the API records nothing.
func (c Config) AnalyticsConfigured() bool {
	return strings.TrimSpace(c.PostHogProjectToken) != ""
}

// FX fallback sources: the jsDelivr CDN first, then its documented mirror. The
// key is emptied to switch the fallback off.
const defaultFXFallbackBaseURLs = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies,https://latest.currency-api.pages.dev/v1/currencies"

func parseBaseURLs(key string, raw string) ([]string, error) {
	urls := make([]string, 0, 2)
	for _, entry := range strings.Split(raw, ",") {
		trimmed := strings.TrimRight(strings.TrimSpace(entry), "/")
		if trimmed == "" {
			continue
		}
		parsed, err := url.Parse(trimmed)
		if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
			return nil, fmt.Errorf("%s must be comma-separated absolute http(s) URLs: %q", key, entry)
		}
		urls = append(urls, trimmed)
	}

	return urls, nil
}

// readApplePrivateKey reads the .p8 key into the PEM the Apple gateway parses.
// Compose cannot carry a multi-line value in an env_file, so the key arrives as
// one line with the newlines written as \n; a key set with real newlines, as a
// shell export or a Kubernetes secret allows, is kept as it is.
func readApplePrivateKey() string {
	value := getEnv("APPLE_PRIVATE_KEY", "")
	if !strings.Contains(value, `\n`) {
		return value
	}

	return strings.ReplaceAll(value, `\n`, "\n")
}

func getEnv(key string, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}

	return fallback
}

// getEnvAllowEmpty reads a setting that an empty value switches off.
func getEnvAllowEmpty(key string, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}

	return fallback
}
