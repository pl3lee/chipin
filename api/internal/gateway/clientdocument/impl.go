// Package clientdocument fetches the OAuth client metadata document a client id
// names, with the guards that keep a public server from becoming a proxy into its
// own network.
package clientdocument

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"syscall"
	"time"

	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
)

const (
	// FetchTimeout bounds one document fetch.
	FetchTimeout = 5 * time.Second
	// MaxDocumentBytes is the most of a document the server reads.
	MaxDocumentBytes = 5 << 10
	// MinCacheAge and MaxCacheAge clamp what the document's Cache-Control asks
	// for, so a server can neither hammer a client's host nor cache stale
	// metadata for long.
	MinCacheAge = 5 * time.Minute
	MaxCacheAge = 24 * time.Hour

	productionAppEnv = "production"
)

// ErrBlockedAddress is a host that resolves to an address a public server must
// never fetch: the server's own loopback, its private network or a link-local
// metadata service.
var ErrBlockedAddress = errors.New("client metadata document host is not public")

// Document is the subset of a client metadata document ChipIn uses.
type Document struct {
	ClientID                string   `json:"client_id"`
	ClientName              string   `json:"client_name"`
	ClientURI               string   `json:"client_uri"`
	LogoURI                 string   `json:"logo_uri"`
	RedirectURIs            []string `json:"redirect_uris"`
	GrantTypes              []string `json:"grant_types"`
	TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method"`
	SoftwareID              string   `json:"software_id"`
	SoftwareVersion         string   `json:"software_version"`
}

// Fetched is a validated document and how long its Cache-Control lets the server
// keep it.
type Fetched struct {
	Document Document
	CacheAge time.Duration
}

type GatewayImpl struct {
	client        *http.Client
	allowLoopback bool
}

// NewGateway builds the fetcher. Outside production it also accepts http on
// loopback, which is how a test serves a document from its own httptest server.
func NewGateway(appEnv string) *GatewayImpl {
	allowLoopback := !strings.EqualFold(strings.TrimSpace(appEnv), productionAppEnv)

	return &GatewayImpl{
		client: &http.Client{
			Timeout: FetchTimeout,
			Transport: &http.Transport{
				DialContext: (&net.Dialer{
					Timeout: FetchTimeout,
					Control: addressGuard(allowLoopback),
				}).DialContext,
				TLSHandshakeTimeout: FetchTimeout,
			},
			CheckRedirect: func(request *http.Request, via []*http.Request) error {
				if len(via) == 0 {
					return nil
				}
				if !strings.EqualFold(request.URL.Host, via[0].URL.Host) {
					return fmt.Errorf("client metadata document redirected to another host: %w", domainoauth.ErrInvalidClientDocument)
				}
				if len(via) >= 3 {
					return fmt.Errorf("client metadata document redirected too often: %w", domainoauth.ErrInvalidClientDocument)
				}

				return nil
			},
		},
		allowLoopback: allowLoopback,
	}
}

// Fetch reads and validates the metadata document at a client id URL.
func (g *GatewayImpl) Fetch(ctx context.Context, clientID string) (Fetched, error) {
	parsed, err := g.parseDocumentURL(clientID)
	if err != nil {
		return Fetched{}, err
	}

	request, requestErr := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if requestErr != nil {
		return Fetched{}, fmt.Errorf("build document request: %w", requestErr)
	}
	request.Header.Set("Accept", "application/json")

	response, doErr := g.client.Do(request)
	if doErr != nil {
		return Fetched{}, fmt.Errorf("fetch client metadata document: %w", doErr)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode != http.StatusOK {
		return Fetched{}, fmt.Errorf("fetch client metadata document: status %d: %w", response.StatusCode, domainoauth.ErrInvalidClientDocument)
	}

	body, readErr := io.ReadAll(io.LimitReader(response.Body, MaxDocumentBytes+1))
	if readErr != nil {
		return Fetched{}, fmt.Errorf("read client metadata document: %w", readErr)
	}
	if len(body) > MaxDocumentBytes {
		return Fetched{}, fmt.Errorf("client metadata document is larger than %d bytes: %w", MaxDocumentBytes, domainoauth.ErrInvalidClientDocument)
	}

	var document Document
	if err := json.Unmarshal(body, &document); err != nil {
		return Fetched{}, fmt.Errorf("decode client metadata document: %w", domainoauth.ErrInvalidClientDocument)
	}
	if err := validateDocument(clientID, document); err != nil {
		return Fetched{}, err
	}

	return Fetched{Document: document, CacheAge: cacheAge(response.Header.Get("Cache-Control"))}, nil
}

// parseDocumentURL accepts the https URL a client id must be, and outside
// production the loopback http URL a test serves.
func (g *GatewayImpl) parseDocumentURL(clientID string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(clientID))
	if err != nil || parsed.Host == "" || parsed.Path == "" || parsed.Path == "/" {
		return nil, fmt.Errorf("client id %q is not a metadata document URL: %w", clientID, domainoauth.ErrInvalidClientID)
	}

	switch strings.ToLower(parsed.Scheme) {
	case "https":
		return parsed, nil
	case "http":
		if g.allowLoopback && isLoopbackHost(parsed.Hostname()) {
			return parsed, nil
		}
	}

	return nil, fmt.Errorf("client id %q must be an https URL: %w", clientID, domainoauth.ErrInvalidClientID)
}

func validateDocument(clientID string, document Document) error {
	if document.ClientID != clientID {
		return fmt.Errorf("client metadata document names client_id %q: %w", document.ClientID, domainoauth.ErrInvalidClientDocument)
	}
	if name := strings.TrimSpace(document.ClientName); name == "" || len(name) > 100 {
		return fmt.Errorf("client metadata document client_name: %w", domainoauth.ErrInvalidClientDocument)
	}
	if len(document.RedirectURIs) == 0 || len(document.RedirectURIs) > domainoauth.MaxRedirectURIs {
		return fmt.Errorf("client metadata document redirect_uris: %w", domainoauth.ErrInvalidClientDocument)
	}
	for _, redirectURI := range document.RedirectURIs {
		if err := domainoauth.ValidateRedirectURI(redirectURI); err != nil {
			return fmt.Errorf("client metadata document redirect_uri %q: %w", redirectURI, domainoauth.ErrInvalidClientDocument)
		}
	}
	if method := strings.TrimSpace(document.TokenEndpointAuthMethod); method != "" && method != "none" {
		return fmt.Errorf("client metadata document token_endpoint_auth_method %q: %w", method, domainoauth.ErrInvalidClientDocument)
	}

	return nil
}

// cacheAge reads the max-age of a Cache-Control header, clamped to what the
// server is willing to trust. A document without one is kept for the minimum.
func cacheAge(header string) time.Duration {
	for _, directive := range strings.Split(header, ",") {
		name, value, found := strings.Cut(strings.TrimSpace(directive), "=")
		if !found || !strings.EqualFold(strings.TrimSpace(name), "max-age") {
			continue
		}
		seconds, err := strconv.Atoi(strings.Trim(strings.TrimSpace(value), `"`))
		if err != nil {
			return MinCacheAge
		}

		age := time.Duration(seconds) * time.Second
		switch {
		case age < MinCacheAge:
			return MinCacheAge
		case age > MaxCacheAge:
			return MaxCacheAge
		default:
			return age
		}
	}

	return MinCacheAge
}

// addressGuard refuses a connection to an address that is this host or its
// network. net.Dialer calls Control after DNS resolution with the address it is
// about to dial, so a name that resolves to a blocked address (or is rebound to
// one after a check) never connects.
func addressGuard(allowLoopback bool) func(network string, address string, conn syscall.RawConn) error {
	return func(_, address string, _ syscall.RawConn) error {
		host, _, err := net.SplitHostPort(address)
		if err != nil {
			return fmt.Errorf("parse dial address %q: %w", address, ErrBlockedAddress)
		}

		ip := net.ParseIP(host)
		if ip == nil {
			return fmt.Errorf("dial address %q is not an IP: %w", address, ErrBlockedAddress)
		}
		if !IsPublicAddress(ip, allowLoopback) {
			return fmt.Errorf("dial address %q: %w", address, ErrBlockedAddress)
		}

		return nil
	}
}

// IsPublicAddress reports whether a document fetch may connect to this address.
func IsPublicAddress(ip net.IP, allowLoopback bool) bool {
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
	}
	if ip.IsUnspecified() || ip.IsMulticast() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return false
	}
	if ip.IsLoopback() {
		return allowLoopback
	}
	if ip.IsPrivate() {
		return false
	}

	// 100.64.0.0/10, the carrier-grade NAT range, is neither private nor
	// link-local to the net package but is never a public document host.
	if ip4 := ip.To4(); ip4 != nil && ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
		return false
	}

	return true
}

func isLoopbackHost(host string) bool {
	switch strings.ToLower(strings.TrimSpace(host)) {
	case "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}
