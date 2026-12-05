package oauth

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

func pgtypeOptionalUUID(value *uuid.UUID) pgtype.UUID {
	if value == nil || *value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: *value, Valid: true}
}

func uuidPtrFromPgtype(value pgtype.UUID) *uuid.UUID {
	if !value.Valid {
		return nil
	}

	parsed := uuid.UUID(value.Bytes)
	return &parsed
}

func pgtypeText(value *string) pgtype.Text {
	if value == nil || *value == "" {
		return pgtype.Text{}
	}

	return pgtype.Text{String: *value, Valid: true}
}

func textPtrFromPgtype(value pgtype.Text) *string {
	if !value.Valid {
		return nil
	}

	text := value.String
	return &text
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func pgtypeOptionalTimestamptz(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}

	return pgtype.Timestamptz{Time: *value, Valid: true}
}

func timePtrFromPgtype(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}

	timeValue := value.Time
	return &timeValue
}

func nonNilStrings(values []string) []string {
	if values == nil {
		return []string{}
	}

	return values
}

func toDomainClient(row sqlc.OauthClient) domainoauth.Client {
	return domainoauth.Client{
		ID:                row.ID,
		Kind:              domainoauth.ClientKind(row.Kind),
		Name:              row.Name,
		URI:               textPtrFromPgtype(row.Uri),
		LogoURI:           textPtrFromPgtype(row.LogoUri),
		RedirectURIs:      row.RedirectUris,
		GrantTypes:        row.GrantTypes,
		SoftwareID:        textPtrFromPgtype(row.SoftwareID),
		SoftwareVersion:   textPtrFromPgtype(row.SoftwareVersion),
		IssuedAt:          row.IssuedAt.Time,
		MetadataExpiresAt: timePtrFromPgtype(row.MetadataExpiresAt),
	}
}

func toDomainGrant(row sqlc.OauthGrant) domainoauth.Grant {
	scopes, _ := domainoauth.ParseScopes(row.Scope)

	return domainoauth.Grant{
		ID:         pgtypeUUIDFromSQLC(row.ID),
		UserID:     pgtypeUUIDFromSQLC(row.UserID),
		ClientID:   row.ClientID,
		Scopes:     scopes,
		CreatedAt:  row.CreatedAt.Time,
		LastUsedAt: timePtrFromPgtype(row.LastUsedAt),
		RevokedAt:  timePtrFromPgtype(row.RevokedAt),
	}
}

func toDomainAccessToken(row sqlc.OauthAccessToken) domainoauth.AccessToken {
	return domainoauth.AccessToken{
		ID:        pgtypeUUIDFromSQLC(row.ID),
		GrantID:   pgtypeUUIDFromSQLC(row.GrantID),
		TokenHash: row.TokenHash,
		CreatedAt: row.CreatedAt.Time,
		ExpiresAt: row.ExpiresAt.Time,
		RevokedAt: timePtrFromPgtype(row.RevokedAt),
	}
}

func toDomainRefreshToken(row sqlc.OauthRefreshToken) domainoauth.RefreshToken {
	return domainoauth.RefreshToken{
		ID:        pgtypeUUIDFromSQLC(row.ID),
		GrantID:   pgtypeUUIDFromSQLC(row.GrantID),
		TokenHash: row.TokenHash,
		CreatedAt: row.CreatedAt.Time,
		ExpiresAt: row.ExpiresAt.Time,
		RotatedAt: timePtrFromPgtype(row.RotatedAt),
		RevokedAt: timePtrFromPgtype(row.RevokedAt),
	}
}

func toDomainAuthorizationRequest(row sqlc.OauthAuthorizationRequest) domainoauth.AuthorizationRequest {
	scopes, _ := domainoauth.ParseScopes(row.Scope)

	return domainoauth.AuthorizationRequest{
		ID:            pgtypeUUIDFromSQLC(row.ID),
		ClientID:      row.ClientID,
		RedirectURI:   row.RedirectUri,
		CodeChallenge: row.CodeChallenge,
		Scopes:        scopes,
		State:         row.State,
		Resource:      row.Resource,
		ExpiresAt:     row.ExpiresAt.Time,
		CreatedAt:     row.CreatedAt.Time,
		UsedAt:        timePtrFromPgtype(row.UsedAt),
	}
}

func toDomainAuthorizationCode(row sqlc.OauthAuthorizationCode) domainoauth.AuthorizationCode {
	scopes, _ := domainoauth.ParseScopes(row.Scope)

	return domainoauth.AuthorizationCode{
		ID:            pgtypeUUIDFromSQLC(row.ID),
		RequestID:     pgtypeUUIDFromSQLC(row.RequestID),
		GrantID:       uuidPtrFromPgtype(row.GrantID),
		UserID:        pgtypeUUIDFromSQLC(row.UserID),
		ClientID:      row.ClientID,
		RedirectURI:   row.RedirectUri,
		CodeChallenge: row.CodeChallenge,
		Scopes:        scopes,
		Resource:      row.Resource,
		CodeHash:      row.CodeHash,
		ExpiresAt:     row.ExpiresAt.Time,
		CreatedAt:     row.CreatedAt.Time,
		UsedAt:        timePtrFromPgtype(row.UsedAt),
	}
}

func toDomainDeviceAuthorization(row sqlc.OauthDeviceAuthorization) domainoauth.DeviceAuthorization {
	scopes, _ := domainoauth.ParseScopes(row.Scope)

	return domainoauth.DeviceAuthorization{
		ID:             pgtypeUUIDFromSQLC(row.ID),
		ClientID:       row.ClientID,
		DeviceCodeHash: row.DeviceCodeHash,
		UserCode:       row.UserCode,
		Scopes:         scopes,
		Resource:       row.Resource,
		Interval:       time.Duration(row.IntervalSeconds) * time.Second,
		ExpiresAt:      row.ExpiresAt.Time,
		CreatedAt:      row.CreatedAt.Time,
		LastPolledAt:   timePtrFromPgtype(row.LastPolledAt),
		UserID:         uuidPtrFromPgtype(row.UserID),
		ApprovedAt:     timePtrFromPgtype(row.ApprovedAt),
		DeniedAt:       timePtrFromPgtype(row.DeniedAt),
		ConsumedAt:     timePtrFromPgtype(row.ConsumedAt),
	}
}

func pgtypeUUIDFromSQLC(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}
