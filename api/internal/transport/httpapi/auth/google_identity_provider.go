package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/pl3lee/chipin/api/internal/config"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
	idtoken "google.golang.org/api/idtoken"
)

type googleIdentity struct {
	Subject string
	Email   string
	// EmailVerified is Google's claim that the person owns the address.
	EmailVerified bool
	// EmailAuthoritative says Google is strong enough for this address to link
	// an existing member: a @gmail.com address or one in a hosted domain.
	EmailAuthoritative bool
	Name               string
	AvatarURL          string
}

type googleIdentityProvider interface {
	Configured() bool
	AuthorizationURL(state string) string
	ExchangeIdentity(ctx context.Context, code string) (googleIdentity, error)
}

type googleOAuthProvider struct {
	clientID        string
	oauthConfig     oauth2.Config
	validateIDToken func(context.Context, string, string) (*idtoken.Payload, error)
}

func newGoogleOAuthProvider(cfg config.Config) *googleOAuthProvider {
	return &googleOAuthProvider{
		clientID:        cfg.GoogleClientID,
		validateIDToken: idtoken.Validate,
		oauthConfig: oauth2.Config{
			ClientID:     cfg.GoogleClientID,
			ClientSecret: cfg.GoogleClientSecret,
			RedirectURL:  cfg.GoogleRedirectURL,
			Scopes:       []string{"openid", "email", "profile"},
			Endpoint:     google.Endpoint,
		},
	}
}

func (p *googleOAuthProvider) Configured() bool {
	return p.oauthConfig.ClientID != "" && p.oauthConfig.ClientSecret != ""
}

func (p *googleOAuthProvider) AuthorizationURL(state string) string {
	return p.oauthConfig.AuthCodeURL(state, oauth2.AccessTypeOnline)
}

func (p *googleOAuthProvider) ExchangeIdentity(ctx context.Context, code string) (googleIdentity, error) {
	token, err := p.oauthConfig.Exchange(ctx, code)
	if err != nil {
		return googleIdentity{}, fmt.Errorf("exchange google authorization code: %w", err)
	}

	rawIDToken, _ := token.Extra("id_token").(string)
	if rawIDToken == "" {
		return googleIdentity{}, errors.New("google token response is missing id_token")
	}

	payload, err := p.validateIDToken(ctx, rawIDToken, p.clientID)
	if err != nil {
		return googleIdentity{}, fmt.Errorf("validate google id token: %w", err)
	}

	email, _ := payload.Claims["email"].(string)
	emailVerified, _ := payload.Claims["email_verified"].(bool)
	hostedDomain, _ := payload.Claims["hd"].(string)
	// An address Google merely verified could still be a consumer address
	// someone typed; only a @gmail.com address or a hosted-domain account is
	// authoritative enough to link to a member who already holds it.
	emailAuthoritative := email != "" && emailVerified &&
		(strings.HasSuffix(strings.ToLower(email), "@gmail.com") || hostedDomain != "")
	name, _ := payload.Claims["name"].(string)
	avatarURL, _ := payload.Claims["picture"].(string)
	return googleIdentity{
		Subject:            payload.Subject,
		Email:              email,
		EmailVerified:      emailVerified,
		EmailAuthoritative: emailAuthoritative,
		Name:               name,
		AvatarURL:          avatarURL,
	}, nil
}
