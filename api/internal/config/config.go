package config

import (
	"fmt"
	"math"
	"net"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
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
	ReportWebhookURL          string
	FXFallbackBaseURLs        []string
	OAuthAccessTokenTTL       time.Duration
	OAuthRefreshTokenTTL      time.Duration
	E2EAuthSecret             string
	LocalAuthBypass           bool
	OtelEnabled               bool
	// PostHogProjectToken is the public PostHog ingest key. It is announced
	// only when TelemetryProvider is posthog and a gate that needs it is on.
	PostHogProjectToken string
	PostHogHost         string
	// Telemetry fields are resolved by Load: provider is off, posthog or otlp,
	// and the gates already fold in the provider, so readers check them as-is.
	TelemetryProvider    string
	TelemetryEvents      bool
	TelemetryErrors      bool
	TelemetryLogs        bool
	TelemetryReplayRate  float64
	TelemetryEnvironment string
	TelemetryRelease     string
	// PushNotifications turns the dispatcher on; PUSH_NOTIFICATIONS=off leaves
	// the pending rows to be skipped as stale.
	PushNotifications   bool
	ExpoPushURL         string
	ExpoAccessToken     string
	SignupMode          domainuser.SignupMode
	SignupAllowedEmails domainuser.SignupAllowlist
	ReviewAccountEmail  string
	ReviewAccountCode   string
	SMTPHost            string
	SMTPPort            int
	SMTPTLS             SMTPTLSMode
	SMTPUsername        string
	SMTPPassword        string
	EmailFrom           string
}

type SMTPTLSMode string

const (
	SMTPTLSModeTLS      SMTPTLSMode = "tls"
	SMTPTLSModeStartTLS SMTPTLSMode = "starttls"
	SMTPTLSModeNone     SMTPTLSMode = "none"
)

func Load() (Config, error) {
	_ = godotenv.Load()

	emailConfig, err := loadEmailConfig()
	if err != nil {
		return Config{}, err
	}
	googleClientID := getEnv("GOOGLE_CLIENT_ID", "")
	googleClientSecret := getEnv("GOOGLE_CLIENT_SECRET", "")
	if (googleClientID == "") != (googleClientSecret == "") {
		if googleClientID == "" {
			return Config{}, fmt.Errorf("GOOGLE_CLIENT_ID is required when GOOGLE_CLIENT_SECRET is set")
		}
		return Config{}, fmt.Errorf("GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set")
	}

	// A personal PostHog key in the public project-token setting would leak a
	// private credential to every client, so startup refuses it outright. The
	// error names the setting only, never the token.
	if IsPersonalPostHogKey(os.Getenv("POSTHOG_PROJECT_TOKEN")) {
		return Config{}, fmt.Errorf("POSTHOG_PROJECT_TOKEN must be a public project key, not a personal key")
	}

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
	reportWebhookURL := strings.TrimSpace(getEnv("REPORT_WEBHOOK_URL", ""))
	if reportWebhookURL != "" && !validReportWebhookURL(reportWebhookURL) {
		return Config{}, fmt.Errorf("REPORT_WEBHOOK_URL must be an http or https URL")
	}

	reviewAccountEmail, reviewAccountCode, err := parseReviewAccount(
		getEnv("REVIEW_ACCOUNT_EMAIL", ""),
		getEnv("REVIEW_ACCOUNT_CODE", ""),
	)
	if err != nil {
		return Config{}, err
	}

	pushNotifications, err := parseSwitch("PUSH_NOTIFICATIONS", getEnv("PUSH_NOTIFICATIONS", "on"))
	if err != nil {
		return Config{}, err
	}

	telemetry, err := parseTelemetry(getEnv("POSTHOG_PROJECT_TOKEN", ""), getEnv("POSTHOG_HOST", defaultPostHogHost))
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

	cfg := Config{
		AppEnv:                    appEnv,
		AppAddr:                   getEnv("APP_ADDR", ":8080"),
		PublicAppOrigin:           getEnv("PUBLIC_APP_ORIGIN", ""),
		PostgresDSN:               postgresDSN,
		RedisAddr:                 getEnv("REDIS_ADDR", "localhost:63799"),
		RedisPass:                 getEnv("REDIS_PASSWORD", ""),
		SessionTTL:                sessionTTL,
		GoogleClientID:            googleClientID,
		GoogleClientSecret:        googleClientSecret,
		GoogleRedirectURL:         getEnv("GOOGLE_REDIRECT_URL", "http://localhost:8080/v1/auth/google/callback"),
		GoogleAuthSuccessRedirect: getEnv("GOOGLE_AUTH_SUCCESS_REDIRECT", "http://localhost:5173/auth/callback"),
		GoogleAuthFailureRedirect: getEnv("GOOGLE_AUTH_FAILURE_REDIRECT", "http://localhost:5173/auth/callback"),
		// Sign in with Apple stays off unless the team, key, private key,
		// services ID and return URL are all set; the bundle ID is the app's.
		AppleBaseURL:         getEnv("APPLE_BASE_URL", "https://appleid.apple.com"),
		AppleBundleID:        getEnv("APPLE_BUNDLE_ID", "app.chipin.mobile"),
		AppleKeyID:           getEnv("APPLE_KEY_ID", ""),
		ApplePrivateKey:      readApplePrivateKey(),
		AppleRedirectURL:     getEnv("APPLE_REDIRECT_URL", ""),
		AppleServicesID:      getEnv("APPLE_SERVICES_ID", ""),
		AppleTeamID:          getEnv("APPLE_TEAM_ID", ""),
		UploadDir:            getEnv("UPLOAD_DIR", "./data/uploads"),
		FXBaseURL:            getEnv("FX_BASE_URL", "https://api.frankfurter.dev"),
		ReportWebhookURL:     reportWebhookURL,
		FXFallbackBaseURLs:   fxFallbackBaseURLs,
		OAuthAccessTokenTTL:  oauthAccessTokenTTL,
		OAuthRefreshTokenTTL: oauthRefreshTokenTTL,
		E2EAuthSecret:        getEnv("E2E_AUTH_SECRET", ""),
		LocalAuthBypass:      localAuthBypass,
		OtelEnabled:          otelEnabled,
		PostHogProjectToken:  strings.TrimSpace(getEnv("POSTHOG_PROJECT_TOKEN", "")),
		PostHogHost:          getEnv("POSTHOG_HOST", defaultPostHogHost),
		TelemetryProvider:    telemetry.provider,
		TelemetryEvents:      telemetry.events,
		TelemetryErrors:      telemetry.errors,
		TelemetryLogs:        telemetry.logs,
		TelemetryReplayRate:  telemetry.replayRate,
		TelemetryEnvironment: telemetry.environment,
		TelemetryRelease:     telemetry.release,
		PushNotifications:    pushNotifications,
		ExpoPushURL:          getEnv("EXPO_PUSH_URL", ""),
		ExpoAccessToken:      getEnv("EXPO_ACCESS_TOKEN", ""),
		SignupMode:           signupMode,
		SignupAllowedEmails:  signupAllowedEmails,
		ReviewAccountEmail:   reviewAccountEmail,
		ReviewAccountCode:    reviewAccountCode,
		SMTPHost:             emailConfig.host,
		SMTPPort:             emailConfig.port,
		SMTPTLS:              emailConfig.tls,
		SMTPUsername:         emailConfig.username,
		SMTPPassword:         emailConfig.password,
		EmailFrom:            emailConfig.from,
	}
	if cfg.ReviewAccountConfigured() && !cfg.EmailConfigured() {
		return Config{}, fmt.Errorf("REVIEW_ACCOUNT_EMAIL needs email sign-in: set SMTP_HOST")
	}
	if !cfg.LocalAuthBypass && !cfg.GoogleConfigured() && !appleConfigured(cfg) && !cfg.EmailConfigured() {
		return Config{}, fmt.Errorf("no sign-in method: set Google, Apple or SMTP settings")
	}
	return cfg, nil
}

type emailConfig struct {
	host     string
	port     int
	tls      SMTPTLSMode
	username string
	password string
	from     string
}

func loadEmailConfig() (emailConfig, error) {
	host := strings.TrimSpace(os.Getenv("SMTP_HOST"))
	if host == "" {
		return emailConfig{}, nil
	}
	port, err := strconv.Atoi(getEnv("SMTP_PORT", "587"))
	if err != nil || port < 1 || port > 65535 {
		return emailConfig{}, fmt.Errorf("SMTP_PORT must be between 1 and 65535")
	}
	defaultTLS := SMTPTLSModeStartTLS
	if port == 465 {
		defaultTLS = SMTPTLSModeTLS
	}
	tlsMode := SMTPTLSMode(strings.ToLower(getEnv("SMTP_TLS", string(defaultTLS))))
	if tlsMode != SMTPTLSModeTLS && tlsMode != SMTPTLSModeStartTLS && tlsMode != SMTPTLSModeNone {
		return emailConfig{}, fmt.Errorf("SMTP_TLS must be tls, starttls or none")
	}
	username, password := os.Getenv("SMTP_USERNAME"), os.Getenv("SMTP_PASSWORD")
	if (username == "") != (password == "") {
		return emailConfig{}, fmt.Errorf("SMTP_USERNAME and SMTP_PASSWORD must be set together")
	}
	from := strings.TrimSpace(os.Getenv("EMAIL_FROM"))
	if from == "" {
		return emailConfig{}, fmt.Errorf("EMAIL_FROM is required when SMTP_HOST is set")
	}
	if _, err := mail.ParseAddress(from); err != nil {
		return emailConfig{}, fmt.Errorf("EMAIL_FROM must be a valid email address")
	}
	return emailConfig{host: host, port: port, tls: tlsMode, username: username, password: password, from: from}, nil
}

func (c Config) EmailConfigured() bool { return c.SMTPHost != "" }

func (c Config) GoogleConfigured() bool { return c.GoogleClientID != "" && c.GoogleClientSecret != "" }

func appleConfigured(c Config) bool {
	return strings.TrimSpace(c.AppleKeyID) != "" && strings.TrimSpace(c.ApplePrivateKey) != "" && strings.TrimSpace(c.AppleRedirectURL) != "" && strings.TrimSpace(c.AppleServicesID) != "" && strings.TrimSpace(c.AppleTeamID) != ""
}

// ReviewAccountConfigured reports whether this server offers the App Review
// sign-in. Both settings are needed together.
func (c Config) ReviewAccountConfigured() bool {
	return c.ReviewAccountEmail != "" && c.ReviewAccountCode != ""
}

// parseReviewAccount reads the App Review sign-in settings: both unset leaves
// the feature off, and one alone, a bad address or a weak hash is an error.
func parseReviewAccount(rawEmail string, rawCode string) (string, string, error) {
	email := strings.TrimSpace(strings.ToLower(rawEmail))
	code := strings.TrimSpace(rawCode)

	switch {
	case email == "" && code == "":
		return "", "", nil
	case email == "" || code == "":
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_CODE must be set together")
	}

	if !isEmailAddress(email) {
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_EMAIL must be an email address")
	}

	if len(code) != 6 || strings.Trim(code, "0123456789") != "" {
		return "", "", fmt.Errorf("REVIEW_ACCOUNT_CODE must be six digits")
	}

	return email, code, nil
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

// AnalyticsConfigured reports whether events or errors are active. Load
// resolves both gates against the provider, so this reads them as-is.
func (c Config) AnalyticsConfigured() bool {
	return c.TelemetryEvents || c.TelemetryErrors
}

type telemetrySettings struct {
	provider    string
	events      bool
	errors      bool
	logs        bool
	replayRate  float64
	environment string
	release     string
}

// parseTelemetry resolves the telemetry settings. The provider defaults to
// PostHog when a project token is set and to off otherwise; both gates fold
// the provider in, and the replay rate is PostHog only.
func parseTelemetry(postHogToken string, postHogHost string) (telemetrySettings, error) {
	provider := strings.ToLower(strings.TrimSpace(getEnv("TELEMETRY_PROVIDER", "")))
	switch provider {
	case "":
		if strings.TrimSpace(postHogToken) != "" {
			provider = "posthog"
		} else {
			provider = "off"
		}
	case "off", "posthog", "otlp":
	default:
		return telemetrySettings{}, fmt.Errorf("TELEMETRY_PROVIDER must be off, posthog or otlp")
	}

	events, err := parseSwitch("TELEMETRY_EVENTS", getEnv("TELEMETRY_EVENTS", "true"))
	if err != nil {
		return telemetrySettings{}, err
	}
	errorsEnabled, err := parseSwitch("TELEMETRY_ERRORS", getEnv("TELEMETRY_ERRORS", "true"))
	if err != nil {
		return telemetrySettings{}, err
	}
	logs, err := parseSwitch("TELEMETRY_LOGS", getEnv("TELEMETRY_LOGS", "false"))
	if err != nil {
		return telemetrySettings{}, err
	}

	replayRate, err := strconv.ParseFloat(getEnv("TELEMETRY_REPLAY_RATE", "0"), 64)
	if err != nil {
		return telemetrySettings{}, fmt.Errorf("parse TELEMETRY_REPLAY_RATE: %w", err)
	}
	if math.IsNaN(replayRate) || math.IsInf(replayRate, 0) || replayRate < 0 || replayRate > 1 {
		return telemetrySettings{}, fmt.Errorf("TELEMETRY_REPLAY_RATE must be a fraction between 0 and 1")
	}
	if provider != "posthog" {
		replayRate = 0
	}

	// An active PostHog provider needs its public ingest key and a safe public
	// host; the errors name the setting only, never its value.
	if provider == "posthog" && (events || errorsEnabled || replayRate > 0) {
		if strings.TrimSpace(postHogToken) == "" {
			return telemetrySettings{}, fmt.Errorf("POSTHOG_PROJECT_TOKEN is required when the PostHog telemetry provider is active")
		}
		if !ValidPostHogHost(postHogHost) {
			return telemetrySettings{}, fmt.Errorf("POSTHOG_HOST must be an absolute HTTPS URL (HTTP only on loopback) with no credentials, query, fragment or whitespace")
		}
	}

	if provider == "otlp" || logs {
		endpoint := strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT"))
		if endpoint == "" {
			return telemetrySettings{}, fmt.Errorf("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT is required when TELEMETRY_PROVIDER=otlp or TELEMETRY_LOGS is on")
		}
		if !validOTLPEndpoint(endpoint) {
			return telemetrySettings{}, fmt.Errorf("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT must be an absolute HTTP(S) URL with no credentials, fragment or whitespace")
		}
	}

	active := provider != "off"
	return telemetrySettings{
		provider:    provider,
		events:      active && events,
		errors:      active && errorsEnabled,
		logs:        logs,
		replayRate:  replayRate,
		environment: strings.TrimSpace(getEnv("TELEMETRY_ENVIRONMENT", "local")),
		release:     strings.TrimSpace(getEnv("TELEMETRY_RELEASE", "unknown")),
	}, nil
}

// IsPersonalPostHogKey reports whether token uses a known personal PostHog
// key format, ignoring whitespace and case. Public project keys from
// PostHog-compatible providers are not personal keys and pass.
func IsPersonalPostHogKey(token string) bool {
	normalized := strings.ToLower(strings.Join(strings.Fields(token), ""))
	return strings.HasPrefix(normalized, "phx_")
}

// ValidPostHogHost reports whether raw is an absolute public PostHog base URL
// safe to announce in discovery: HTTPS, or HTTP on loopback only, with a valid
// host and no credentials, query, fragment or whitespace. Discovery checks it
// again so a hand-built Config never exposes a raw unsafe host.
func ValidPostHogHost(raw string) bool {
	parsed, ok := parseAbsoluteURL(raw)
	if !ok || parsed.User != nil || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return false
	}
	hostname := parsed.Hostname()
	if !validPublicHostname(hostname) {
		return false
	}
	switch parsed.Scheme {
	case "https":
		return true
	case "http":
		return isLoopbackHostname(hostname)
	default:
		return false
	}
}

func validOTLPEndpoint(raw string) bool {
	parsed, ok := parseAbsoluteURL(raw)
	if !ok || parsed.User != nil || parsed.Fragment != "" {
		return false
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return false
	}
	return validHostname(parsed.Hostname())
}

func parseAbsoluteURL(raw string) (*url.URL, bool) {
	if raw == "" || strings.ContainsAny(raw, " \t\r\n") {
		return nil, false
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return nil, false
	}
	if port := parsed.Port(); port != "" {
		number, err := strconv.Atoi(port)
		if err != nil || number < 1 || number > 65535 {
			return nil, false
		}
	}
	return parsed, true
}

func validReportWebhookURL(raw string) bool {
	u, ok := parseAbsoluteURL(raw)
	return ok && (u.Scheme == "http" || u.Scheme == "https") && u.User == nil && u.Fragment == ""
}

func validPublicHostname(hostname string) bool {
	if !validHostname(hostname) {
		return false
	}
	if net.ParseIP(hostname) != nil || hostname == "localhost" {
		return true
	}
	return strings.Contains(hostname, ".")
}

func validHostname(hostname string) bool {
	if hostname == "" || len(hostname) > 253 {
		return false
	}
	if net.ParseIP(hostname) != nil {
		return true
	}
	for _, label := range strings.Split(hostname, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, r := range label {
			if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') && r != '-' {
				return false
			}
		}
	}
	return true
}

func isLoopbackHostname(hostname string) bool {
	if hostname == "localhost" || strings.HasSuffix(hostname, ".localhost") {
		return true
	}
	ip := net.ParseIP(hostname)
	return ip != nil && ip.IsLoopback()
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
