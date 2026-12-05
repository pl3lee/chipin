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
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type RepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewOAuthRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *RepositoryImpl {
	return &RepositoryImpl{queries: queries, transactor: transactor}
}

// inTx runs the writes of one flow in a single transaction, so a failure part
// way leaves nothing behind.
func (r *RepositoryImpl) inTx(ctx context.Context, action string, fn func(*sqlc.Queries) error) error {
	if err := r.transactor.InTx(ctx, r.queries, fn); err != nil {
		return fmt.Errorf("%s: %w", action, err)
	}

	return nil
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
	return createGrant(ctx, r.queries, input)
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
	return createAccessToken(ctx, r.queries, input)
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
	return createRefreshToken(ctx, r.queries, input)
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

// RotateRefreshToken rotates one refresh token and records the pair the grant
// issues in the same transaction. A rotation that commits while an insert fails
// would leave the client with no pair, and its retry would revoke the grant.
func (r *RepositoryImpl) RotateRefreshToken(ctx context.Context, input domainoauth.RotateRefreshTokenInput) error {
	return r.inTx(ctx, "rotate oauth refresh token", func(queries *sqlc.Queries) error {
		rotated, err := rotateRefreshToken(ctx, queries, input.Current)
		if err != nil {
			return err
		}
		if input.Scopes != nil {
			if _, err := updateGrantScope(ctx, queries, domainoauth.Grant{ID: rotated.GrantID, Scopes: *input.Scopes}); err != nil {
				return err
			}
		}
		if _, err := createAccessToken(ctx, queries, input.Issue.Access); err != nil {
			return err
		}
		_, err = createRefreshToken(ctx, queries, input.Issue.Refresh)

		return err
	})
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

// DecideAuthorizationRequest consumes the request and, on approval, stores the
// code it hands back in one transaction. A failed insert must not burn the
// person's consent: the request stays pending so the decision can be retried.
func (r *RepositoryImpl) DecideAuthorizationRequest(ctx context.Context, input domainoauth.DecideAuthorizationRequestInput) error {
	return r.inTx(ctx, "decide oauth authorization request", func(queries *sqlc.Queries) error {
		if _, err := markAuthorizationRequestUsed(ctx, queries, input.RequestID, input.UsedAt); err != nil {
			return err
		}
		if input.Code == nil {
			return nil
		}
		_, err := createAuthorizationCode(ctx, queries, *input.Code)

		return err
	})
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

// RedeemAuthorizationCode marks the code used, creates the grant it approved
// and records that grant's first pair in one transaction, so a code that loses
// the conditional update leaves neither a grant nor a token behind.
func (r *RepositoryImpl) RedeemAuthorizationCode(ctx context.Context, input domainoauth.RedeemAuthorizationCodeInput) error {
	return r.inTx(ctx, "redeem oauth authorization code", func(queries *sqlc.Queries) error {
		// The grant exists first: the code records its id, which the foreign key
		// checks at once. A code that loses the race rolls all of it back.
		if _, err := createGrant(ctx, queries, input.Grant); err != nil {
			return err
		}
		if _, err := markAuthorizationCodeUsed(ctx, queries, input.CodeID, input.Grant.ID, input.UsedAt); err != nil {
			return err
		}
		if _, err := createAccessToken(ctx, queries, input.Issue.Access); err != nil {
			return err
		}
		_, err := createRefreshToken(ctx, queries, input.Issue.Refresh)

		return err
	})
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

// ConsumeDeviceAuthorization marks the device request consumed, creates the
// grant the person approved and records its first pair in one transaction.
func (r *RepositoryImpl) ConsumeDeviceAuthorization(ctx context.Context, input domainoauth.ConsumeDeviceAuthorizationInput) error {
	return r.inTx(ctx, "consume oauth device authorization", func(queries *sqlc.Queries) error {
		if _, err := consumeDeviceAuthorization(ctx, queries, input.DeviceID, input.ConsumedAt); err != nil {
			return err
		}
		if _, err := createGrant(ctx, queries, input.Grant); err != nil {
			return err
		}
		if _, err := createAccessToken(ctx, queries, input.Issue.Access); err != nil {
			return err
		}
		_, err := createRefreshToken(ctx, queries, input.Issue.Refresh)

		return err
	})
}

// The helpers below take the queries of the transaction they run in, so a flow
// can write its several rows as one unit of work.

func createGrant(ctx context.Context, queries *sqlc.Queries, input domainoauth.Grant) (domainoauth.Grant, error) {
	row, err := queries.CreateOAuthGrant(ctx, sqlc.CreateOAuthGrantParams{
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

func createAccessToken(ctx context.Context, queries *sqlc.Queries, input domainoauth.AccessToken) (domainoauth.AccessToken, error) {
	row, err := queries.CreateOAuthAccessToken(ctx, sqlc.CreateOAuthAccessTokenParams{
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

func createRefreshToken(ctx context.Context, queries *sqlc.Queries, input domainoauth.RefreshToken) (domainoauth.RefreshToken, error) {
	row, err := queries.CreateOAuthRefreshToken(ctx, sqlc.CreateOAuthRefreshTokenParams{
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

func updateGrantScope(ctx context.Context, queries *sqlc.Queries, input domainoauth.Grant) (domainoauth.Grant, error) {
	row, err := queries.UpdateOAuthGrantScope(ctx, sqlc.UpdateOAuthGrantScopeParams{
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

func rotateRefreshToken(ctx context.Context, queries *sqlc.Queries, input domainoauth.RefreshToken) (domainoauth.RefreshToken, error) {
	if input.RotatedAt == nil {
		return domainoauth.RefreshToken{}, fmt.Errorf("rotate oauth refresh token: %w", domainoauth.ErrInvalidGrant)
	}

	row, err := queries.RotateOAuthRefreshToken(ctx, sqlc.RotateOAuthRefreshTokenParams{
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

func markAuthorizationCodeUsed(ctx context.Context, queries *sqlc.Queries, codeID uuid.UUID, grantID uuid.UUID, usedAt time.Time) (domainoauth.AuthorizationCode, error) {
	row, err := queries.MarkOAuthAuthorizationCodeUsed(ctx, sqlc.MarkOAuthAuthorizationCodeUsedParams{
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

func consumeDeviceAuthorization(ctx context.Context, queries *sqlc.Queries, deviceID uuid.UUID, consumedAt time.Time) (domainoauth.DeviceAuthorization, error) {
	row, err := queries.ConsumeOAuthDeviceAuthorization(ctx, sqlc.ConsumeOAuthDeviceAuthorizationParams{
		ID:         pgtypeUUID(deviceID),
		ConsumedAt: pgtypeTimestamptz(consumedAt),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainoauth.DeviceAuthorization{}, fmt.Errorf("consume device authorization: %w", domainoauth.ErrInvalidGrant)
		}

		return domainoauth.DeviceAuthorization{}, fmt.Errorf("consume device authorization: %w", err)
	}

	return toDomainDeviceAuthorization(row), nil
}

func markAuthorizationRequestUsed(ctx context.Context, queries *sqlc.Queries, requestID uuid.UUID, usedAt time.Time) (domainoauth.AuthorizationRequest, error) {
	row, err := queries.MarkOAuthAuthorizationRequestUsed(ctx, sqlc.MarkOAuthAuthorizationRequestUsedParams{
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

func createAuthorizationCode(ctx context.Context, queries *sqlc.Queries, input domainoauth.AuthorizationCode) (domainoauth.AuthorizationCode, error) {
	row, err := queries.CreateOAuthAuthorizationCode(ctx, sqlc.CreateOAuthAuthorizationCodeParams{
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
