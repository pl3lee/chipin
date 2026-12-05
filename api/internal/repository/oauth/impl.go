// Package oauth stores OAuth clients, approvals, codes and tokens.
package oauth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type RepositoryImpl struct {
	queries *sqlc.Queries
}

func NewOAuthRepository(queries *sqlc.Queries) *RepositoryImpl {
	return &RepositoryImpl{queries: queries}
}

func (r *RepositoryImpl) UpsertClient(ctx context.Context, input domainoauth.Client) (domainoauth.Client, error) {
	row, err := r.queries.CreateOAuthClient(ctx, sqlc.CreateOAuthClientParams{
		ID:                input.ID,
		Kind:              string(input.Kind),
		Name:              input.Name,
		Uri:               pgtypeText(input.URI),
		LogoUri:           pgtypeText(input.LogoURI),
		RedirectUris:      nonNilStrings(input.RedirectURIs),
		GrantTypes:        nonNilStrings(input.GrantTypes),
		SoftwareID:        pgtypeText(input.SoftwareID),
		SoftwareVersion:   pgtypeText(input.SoftwareVersion),
		IssuedAt:          pgtypeTimestamptz(input.IssuedAt),
		MetadataExpiresAt: pgtypeOptionalTimestamptz(input.MetadataExpiresAt),
	})
	if err != nil {
		return domainoauth.Client{}, fmt.Errorf("upsert oauth client: %w", err)
	}

	return toDomainClient(row), nil
}

func (r *RepositoryImpl) GetClient(ctx context.Context, clientID string) (domainoauth.Client, error) {
	row, err := r.queries.GetOAuthClientByID(ctx, clientID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.Client{}, fmt.Errorf("get oauth client: %w", domainoauth.ErrClientNotFound)
		}

		return domainoauth.Client{}, fmt.Errorf("get oauth client: %w", err)
	}

	return toDomainClient(row), nil
}

func (r *RepositoryImpl) DeleteClient(ctx context.Context, clientID string) error {
	if err := r.queries.DeleteOAuthClient(ctx, clientID); err != nil {
		return fmt.Errorf("delete oauth client: %w", err)
	}

	return nil
}

func (r *RepositoryImpl) CreateGrant(ctx context.Context, input domainoauth.Grant) (domainoauth.Grant, error) {
	row, err := r.queries.CreateOAuthGrant(ctx, sqlc.CreateOAuthGrantParams{
		ID:         pgtypeUUID(input.ID),
		UserID:     pgtypeUUID(input.UserID),
		ClientID:   input.ClientID,
		Scope:      input.Scopes.String(),
		CreatedAt:  pgtypeTimestamptz(input.CreatedAt),
		LastUsedAt: pgtypeOptionalTimestamptz(input.LastUsedAt),
		RevokedAt:  pgtypeOptionalTimestamptz(input.RevokedAt),
	})
	if err != nil {
		return domainoauth.Grant{}, fmt.Errorf("create oauth grant: %w", err)
	}

	return toDomainGrant(row), nil
}

func (r *RepositoryImpl) GetGrant(ctx context.Context, grantID uuid.UUID) (domainoauth.Grant, error) {
	row, err := r.queries.GetOAuthGrantByID(ctx, pgtypeUUID(grantID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.Grant{}, fmt.Errorf("get oauth grant: %w", domainoauth.ErrGrantNotFound)
		}

		return domainoauth.Grant{}, fmt.Errorf("get oauth grant: %w", err)
	}

	return toDomainGrant(row), nil
}

func (r *RepositoryImpl) ListGrantsByUser(ctx context.Context, userID uuid.UUID) ([]domainoauth.Grant, error) {
	rows, err := r.queries.ListOAuthGrantsByUser(ctx, pgtypeUUID(userID))
	if err != nil {
		return nil, fmt.Errorf("list oauth grants: %w", err)
	}

	grants := make([]domainoauth.Grant, 0, len(rows))
	for _, row := range rows {
		grants = append(grants, toDomainGrant(row))
	}

	return grants, nil
}

func (r *RepositoryImpl) TouchGrantLastUsed(ctx context.Context, input domainoauth.Grant) error {
	if input.LastUsedAt == nil {
		return nil
	}

	if err := r.queries.TouchOAuthGrantLastUsed(ctx, sqlc.TouchOAuthGrantLastUsedParams{
		ID:         pgtypeUUID(input.ID),
		LastUsedAt: pgtypeTimestamptz(*input.LastUsedAt),
	}); err != nil {
		return fmt.Errorf("touch oauth grant last used: %w", err)
	}

	return nil
}

func (r *RepositoryImpl) UpdateGrantScope(ctx context.Context, input domainoauth.Grant) (domainoauth.Grant, error) {
	row, err := r.queries.UpdateOAuthGrantScope(ctx, sqlc.UpdateOAuthGrantScopeParams{
		ID:    pgtypeUUID(input.ID),
		Scope: input.Scopes.String(),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.Grant{}, fmt.Errorf("narrow oauth grant scope: %w", domainoauth.ErrGrantNotFound)
		}

		return domainoauth.Grant{}, fmt.Errorf("narrow oauth grant scope: %w", err)
	}

	return toDomainGrant(row), nil
}

func (r *RepositoryImpl) RevokeGrantForUser(ctx context.Context, input domainoauth.Grant) (domainoauth.Grant, error) {
	if input.RevokedAt == nil {
		return domainoauth.Grant{}, fmt.Errorf("revoke oauth grant: %w", domainoauth.ErrGrantNotFound)
	}

	row, err := r.queries.RevokeOAuthGrantForUser(ctx, sqlc.RevokeOAuthGrantForUserParams{
		ID:        pgtypeUUID(input.ID),
		UserID:    pgtypeUUID(input.UserID),
		RevokedAt: pgtypeTimestamptz(*input.RevokedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.Grant{}, fmt.Errorf("revoke oauth grant: %w", domainoauth.ErrGrantNotFound)
		}

		return domainoauth.Grant{}, fmt.Errorf("revoke oauth grant: %w", err)
	}

	return toDomainGrant(row), nil
}

func (r *RepositoryImpl) RevokeGrant(ctx context.Context, grantID uuid.UUID, revokedAt time.Time) error {
	if err := r.queries.RevokeOAuthGrant(ctx, sqlc.RevokeOAuthGrantParams{
		ID:        pgtypeUUID(grantID),
		RevokedAt: pgtypeTimestamptz(revokedAt),
	}); err != nil {
		return fmt.Errorf("revoke oauth grant: %w", err)
	}

	return nil
}

// RevokeGrantTokens drops every live token of a grant. It runs after the grant
// itself is revoked, so a token that is read between the two writes still finds
// its grant revoked.
func (r *RepositoryImpl) RevokeGrantTokens(ctx context.Context, grantID uuid.UUID, revokedAt time.Time) error {
	if err := r.queries.RevokeOAuthTokensForGrant(ctx, sqlc.RevokeOAuthTokensForGrantParams{
		GrantID:   pgtypeUUID(grantID),
		RevokedAt: pgtypeTimestamptz(revokedAt),
	}); err != nil {
		return fmt.Errorf("revoke oauth access tokens: %w", err)
	}
	if err := r.queries.RevokeOAuthRefreshTokensForGrant(ctx, sqlc.RevokeOAuthRefreshTokensForGrantParams{
		GrantID:   pgtypeUUID(grantID),
		RevokedAt: pgtypeTimestamptz(revokedAt),
	}); err != nil {
		return fmt.Errorf("revoke oauth refresh tokens: %w", err)
	}

	return nil
}

func (r *RepositoryImpl) CreateAccessToken(ctx context.Context, input domainoauth.AccessToken) (domainoauth.AccessToken, error) {
	row, err := r.queries.CreateOAuthAccessToken(ctx, sqlc.CreateOAuthAccessTokenParams{
		ID:        pgtypeUUID(input.ID),
		GrantID:   pgtypeUUID(input.GrantID),
		TokenHash: input.TokenHash,
		CreatedAt: pgtypeTimestamptz(input.CreatedAt),
		ExpiresAt: pgtypeTimestamptz(input.ExpiresAt),
		RevokedAt: pgtypeOptionalTimestamptz(input.RevokedAt),
	})
	if err != nil {
		return domainoauth.AccessToken{}, fmt.Errorf("create oauth access token: %w", err)
	}

	return toDomainAccessToken(row), nil
}

func (r *RepositoryImpl) GetAccessTokenByHash(ctx context.Context, tokenHash string) (domainoauth.AccessToken, error) {
	row, err := r.queries.GetOAuthAccessTokenByHash(ctx, tokenHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.AccessToken{}, fmt.Errorf("get oauth access token: %w", domainoauth.ErrInvalidToken)
		}

		return domainoauth.AccessToken{}, fmt.Errorf("get oauth access token: %w", err)
	}

	return toDomainAccessToken(row), nil
}

func (r *RepositoryImpl) CreateRefreshToken(ctx context.Context, input domainoauth.RefreshToken) (domainoauth.RefreshToken, error) {
	row, err := r.queries.CreateOAuthRefreshToken(ctx, sqlc.CreateOAuthRefreshTokenParams{
		ID:        pgtypeUUID(input.ID),
		GrantID:   pgtypeUUID(input.GrantID),
		TokenHash: input.TokenHash,
		CreatedAt: pgtypeTimestamptz(input.CreatedAt),
		ExpiresAt: pgtypeTimestamptz(input.ExpiresAt),
		RotatedAt: pgtypeOptionalTimestamptz(input.RotatedAt),
		RevokedAt: pgtypeOptionalTimestamptz(input.RevokedAt),
	})
	if err != nil {
		return domainoauth.RefreshToken{}, fmt.Errorf("create oauth refresh token: %w", err)
	}

	return toDomainRefreshToken(row), nil
}

func (r *RepositoryImpl) GetRefreshTokenByHash(ctx context.Context, tokenHash string) (domainoauth.RefreshToken, error) {
	row, err := r.queries.GetOAuthRefreshTokenByHash(ctx, tokenHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.RefreshToken{}, fmt.Errorf("get oauth refresh token: %w", domainoauth.ErrInvalidGrant)
		}

		return domainoauth.RefreshToken{}, fmt.Errorf("get oauth refresh token: %w", err)
	}

	return toDomainRefreshToken(row), nil
}

func (r *RepositoryImpl) RotateRefreshToken(ctx context.Context, input domainoauth.RefreshToken) (domainoauth.RefreshToken, error) {
	if input.RotatedAt == nil {
		return domainoauth.RefreshToken{}, fmt.Errorf("rotate oauth refresh token: %w", domainoauth.ErrInvalidGrant)
	}

	row, err := r.queries.RotateOAuthRefreshToken(ctx, sqlc.RotateOAuthRefreshTokenParams{
		ID:        pgtypeUUID(input.ID),
		RotatedAt: pgtypeTimestamptz(*input.RotatedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.RefreshToken{}, fmt.Errorf("rotate oauth refresh token: %w", domainoauth.ErrInvalidGrant)
		}

		return domainoauth.RefreshToken{}, fmt.Errorf("rotate oauth refresh token: %w", err)
	}

	return toDomainRefreshToken(row), nil
}

func (r *RepositoryImpl) CreateAuthorizationRequest(ctx context.Context, input domainoauth.AuthorizationRequest) (domainoauth.AuthorizationRequest, error) {
	row, err := r.queries.CreateOAuthAuthorizationRequest(ctx, sqlc.CreateOAuthAuthorizationRequestParams{
		ID:            pgtypeUUID(input.ID),
		ClientID:      input.ClientID,
		RedirectUri:   input.RedirectURI,
		CodeChallenge: input.CodeChallenge,
		Scope:         input.Scopes.String(),
		State:         input.State,
		Resource:      input.Resource,
		ExpiresAt:     pgtypeTimestamptz(input.ExpiresAt),
		CreatedAt:     pgtypeTimestamptz(input.CreatedAt),
		UsedAt:        pgtypeOptionalTimestamptz(input.UsedAt),
	})
	if err != nil {
		return domainoauth.AuthorizationRequest{}, fmt.Errorf("create authorization request: %w", err)
	}

	return toDomainAuthorizationRequest(row), nil
}

func (r *RepositoryImpl) GetAuthorizationRequest(ctx context.Context, requestID uuid.UUID) (domainoauth.AuthorizationRequest, error) {
	row, err := r.queries.GetOAuthAuthorizationRequestByID(ctx, pgtypeUUID(requestID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.AuthorizationRequest{}, fmt.Errorf("get authorization request: %w", domainoauth.ErrAuthorizationRequestNotFound)
		}

		return domainoauth.AuthorizationRequest{}, fmt.Errorf("get authorization request: %w", err)
	}

	return toDomainAuthorizationRequest(row), nil
}

func (r *RepositoryImpl) MarkAuthorizationRequestUsed(ctx context.Context, requestID uuid.UUID, usedAt time.Time) (domainoauth.AuthorizationRequest, error) {
	row, err := r.queries.MarkOAuthAuthorizationRequestUsed(ctx, sqlc.MarkOAuthAuthorizationRequestUsedParams{
		ID:     pgtypeUUID(requestID),
		UsedAt: pgtypeTimestamptz(usedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.AuthorizationRequest{}, fmt.Errorf("mark authorization request used: %w", domainoauth.ErrAuthorizationRequestUsed)
		}

		return domainoauth.AuthorizationRequest{}, fmt.Errorf("mark authorization request used: %w", err)
	}

	return toDomainAuthorizationRequest(row), nil
}

func (r *RepositoryImpl) CreateAuthorizationCode(ctx context.Context, input domainoauth.AuthorizationCode) (domainoauth.AuthorizationCode, error) {
	row, err := r.queries.CreateOAuthAuthorizationCode(ctx, sqlc.CreateOAuthAuthorizationCodeParams{
		ID:            pgtypeUUID(input.ID),
		RequestID:     pgtypeUUID(input.RequestID),
		GrantID:       pgtypeOptionalUUID(input.GrantID),
		UserID:        pgtypeUUID(input.UserID),
		ClientID:      input.ClientID,
		RedirectUri:   input.RedirectURI,
		CodeChallenge: input.CodeChallenge,
		Scope:         input.Scopes.String(),
		Resource:      input.Resource,
		CodeHash:      input.CodeHash,
		ExpiresAt:     pgtypeTimestamptz(input.ExpiresAt),
		CreatedAt:     pgtypeTimestamptz(input.CreatedAt),
		UsedAt:        pgtypeOptionalTimestamptz(input.UsedAt),
	})
	if err != nil {
		return domainoauth.AuthorizationCode{}, fmt.Errorf("create authorization code: %w", err)
	}

	return toDomainAuthorizationCode(row), nil
}

func (r *RepositoryImpl) GetAuthorizationCodeByHash(ctx context.Context, codeHash string) (domainoauth.AuthorizationCode, error) {
	row, err := r.queries.GetOAuthAuthorizationCodeByHash(ctx, codeHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.AuthorizationCode{}, fmt.Errorf("get authorization code: %w", domainoauth.ErrInvalidGrant)
		}

		return domainoauth.AuthorizationCode{}, fmt.Errorf("get authorization code: %w", err)
	}

	return toDomainAuthorizationCode(row), nil
}

func (r *RepositoryImpl) MarkAuthorizationCodeUsed(ctx context.Context, codeID uuid.UUID, grantID uuid.UUID, usedAt time.Time) (domainoauth.AuthorizationCode, error) {
	row, err := r.queries.MarkOAuthAuthorizationCodeUsed(ctx, sqlc.MarkOAuthAuthorizationCodeUsedParams{
		ID:      pgtypeUUID(codeID),
		UsedAt:  pgtypeTimestamptz(usedAt),
		GrantID: pgtypeUUID(grantID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.AuthorizationCode{}, fmt.Errorf("mark authorization code used: %w", domainoauth.ErrInvalidGrant)
		}

		return domainoauth.AuthorizationCode{}, fmt.Errorf("mark authorization code used: %w", err)
	}

	return toDomainAuthorizationCode(row), nil
}

func (r *RepositoryImpl) CreateDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error) {
	row, err := r.queries.CreateOAuthDeviceAuthorization(ctx, sqlc.CreateOAuthDeviceAuthorizationParams{
		ID:              pgtypeUUID(input.ID),
		ClientID:        input.ClientID,
		DeviceCodeHash:  input.DeviceCodeHash,
		UserCode:        input.UserCode,
		Scope:           input.Scopes.String(),
		Resource:        input.Resource,
		IntervalSeconds: int32(input.Interval.Seconds()),
		ExpiresAt:       pgtypeTimestamptz(input.ExpiresAt),
		CreatedAt:       pgtypeTimestamptz(input.CreatedAt),
		LastPolledAt:    pgtypeOptionalTimestamptz(input.LastPolledAt),
		UserID:          pgtypeOptionalUUID(input.UserID),
		ApprovedAt:      pgtypeOptionalTimestamptz(input.ApprovedAt),
		DeniedAt:        pgtypeOptionalTimestamptz(input.DeniedAt),
		ConsumedAt:      pgtypeOptionalTimestamptz(input.ConsumedAt),
	})
	if err != nil {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("create device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func (r *RepositoryImpl) GetDeviceAuthorizationByDeviceCodeHash(ctx context.Context, deviceCodeHash string) (domainoauth.DeviceAuthorization, error) {
	row, err := r.queries.GetOAuthDeviceAuthorizationByDeviceCodeHash(ctx, deviceCodeHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.DeviceAuthorization{}, fmt.Errorf("get device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
		}

		return domainoauth.DeviceAuthorization{}, fmt.Errorf("get device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func (r *RepositoryImpl) GetDeviceAuthorizationByUserCode(ctx context.Context, userCode string) (domainoauth.DeviceAuthorization, error) {
	row, err := r.queries.GetOAuthDeviceAuthorizationByUserCode(ctx, userCode)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.DeviceAuthorization{}, fmt.Errorf("get device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
		}

		return domainoauth.DeviceAuthorization{}, fmt.Errorf("get device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func (r *RepositoryImpl) TouchDevicePoll(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error) {
	row, err := r.queries.TouchOAuthDevicePoll(ctx, sqlc.TouchOAuthDevicePollParams{
		ID:              pgtypeUUID(input.ID),
		LastPolledAt:    pgtypeOptionalTimestamptz(input.LastPolledAt),
		IntervalSeconds: int32(input.Interval.Seconds()),
	})
	if err != nil {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("record device poll: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func (r *RepositoryImpl) ApproveDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error) {
	if input.UserID == nil || input.ApprovedAt == nil {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("approve device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
	}

	row, err := r.queries.ApproveOAuthDeviceAuthorization(ctx, sqlc.ApproveOAuthDeviceAuthorizationParams{
		ID:         pgtypeUUID(input.ID),
		UserID:     pgtypeUUID(*input.UserID),
		ApprovedAt: pgtypeTimestamptz(*input.ApprovedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.DeviceAuthorization{}, fmt.Errorf("approve device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
		}

		return domainoauth.DeviceAuthorization{}, fmt.Errorf("approve device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func (r *RepositoryImpl) DenyDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error) {
	if input.UserID == nil || input.DeniedAt == nil {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("deny device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
	}

	row, err := r.queries.DenyOAuthDeviceAuthorization(ctx, sqlc.DenyOAuthDeviceAuthorizationParams{
		ID:       pgtypeUUID(input.ID),
		UserID:   pgtypeUUID(*input.UserID),
		DeniedAt: pgtypeTimestamptz(*input.DeniedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.DeviceAuthorization{}, fmt.Errorf("deny device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
		}

		return domainoauth.DeviceAuthorization{}, fmt.Errorf("deny device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func (r *RepositoryImpl) ConsumeDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error) {
	if input.ConsumedAt == nil {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("consume device authorization: %w", domainoauth.ErrInvalidGrant)
	}

	row, err := r.queries.ConsumeOAuthDeviceAuthorization(ctx, sqlc.ConsumeOAuthDeviceAuthorizationParams{
		ID:         pgtypeUUID(input.ID),
		ConsumedAt: pgtypeTimestamptz(*input.ConsumedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.DeviceAuthorization{}, fmt.Errorf("consume device authorization: %w", domainoauth.ErrInvalidGrant)
		}

		return domainoauth.DeviceAuthorization{}, fmt.Errorf("consume device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}
