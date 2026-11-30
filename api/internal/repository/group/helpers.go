package group

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

func uuidFromPgtype(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}

func textFromPgtype(value pgtype.Text) string {
	if !value.Valid {
		return ""
	}

	return value.String
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func timeFromPgtype(value pgtype.Timestamptz) time.Time {
	if !value.Valid {
		return time.Time{}
	}

	return value.Time
}

func pgtypeTimestamptzPtr(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}

	return pgtype.Timestamptz{Time: *value, Valid: true}
}

func timePtrFromPgtype(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}

	converted := value.Time

	return &converted
}

func pgtypeInt4Ptr(value *int32) pgtype.Int4 {
	if value == nil {
		return pgtype.Int4{}
	}

	return pgtype.Int4{Int32: *value, Valid: true}
}

func int32PtrFromPgtype(value pgtype.Int4) *int32 {
	if !value.Valid {
		return nil
	}

	converted := value.Int32

	return &converted
}

func smallestDefaultWeight(members []domaingroup.Member) *int32 {
	var smallest int32
	found := false
	for _, member := range members {
		if member.DefaultWeight == nil {
			continue
		}
		if !found || *member.DefaultWeight < smallest {
			smallest = *member.DefaultWeight
			found = true
		}
	}
	if !found {
		return nil
	}

	return &smallest
}

func toDomainGroup(row sqlc.Group) domaingroup.Group {
	return domaingroup.Group{
		ID:              uuidFromPgtype(row.ID),
		Name:            row.Name,
		Kind:            domaingroup.Kind(row.Kind),
		DefaultCurrency: money.Currency(row.DefaultCurrency),
		SimplifyDebts:   row.SimplifyDebts,
		InviteToken:     row.InviteToken,
		CreatedByUserID: uuidFromPgtype(row.CreatedByUserID),
		ArchivedAt:      timePtrFromPgtype(row.ArchivedAt),
		CreatedAt:       timeFromPgtype(row.CreatedAt),
		UpdatedAt:       timeFromPgtype(row.UpdatedAt),
	}
}

func toDomainMember(row sqlc.ListGroupMembersRow) domaingroup.Member {
	return domaingroup.Member{
		User: domainuser.User{
			ID:              uuidFromPgtype(row.ID),
			Email:           textFromPgtype(row.Email),
			GoogleSubject:   textFromPgtype(row.GoogleSubject),
			Name:            row.Name,
			AvatarURL:       row.AvatarUrl,
			DefaultCurrency: row.DefaultCurrency,
			CreatedByUserID: uuidFromPgtype(row.CreatedByUserID),
			CreatedAt:       timeFromPgtype(row.CreatedAt),
			UpdatedAt:       timeFromPgtype(row.UpdatedAt),
			DeletedAt:       timeFromPgtype(row.DeletedAt),
		},
		DefaultWeight: int32PtrFromPgtype(row.DefaultWeight),
		JoinedAt:      timeFromPgtype(row.JoinedAt),
	}
}

func toDomainUser(row sqlc.User) domainuser.User {
	return domainuser.User{
		ID:              uuidFromPgtype(row.ID),
		Email:           textFromPgtype(row.Email),
		GoogleSubject:   textFromPgtype(row.GoogleSubject),
		Name:            row.Name,
		AvatarURL:       row.AvatarUrl,
		DefaultCurrency: row.DefaultCurrency,
		CreatedByUserID: uuidFromPgtype(row.CreatedByUserID),
		CreatedAt:       timeFromPgtype(row.CreatedAt),
		UpdatedAt:       timeFromPgtype(row.UpdatedAt),
		DeletedAt:       timeFromPgtype(row.DeletedAt),
	}
}
