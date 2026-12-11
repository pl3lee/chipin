package activity

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

const (
	pushStateNone    = "none"
	pushStatePending = "pending"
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

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func timeFromPgtype(value pgtype.Timestamptz) time.Time {
	if !value.Valid {
		return time.Time{}
	}

	return value.Time
}

func marshalPayload(payload domainactivity.Payload) ([]byte, error) {
	data, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal activity payload: %w", err)
	}

	return data, nil
}

func unmarshalPayload(value []byte) (domainactivity.Payload, error) {
	var payload domainactivity.Payload
	if len(value) == 0 {
		return payload, nil
	}

	if err := json.Unmarshal(value, &payload); err != nil {
		return domainactivity.Payload{}, fmt.Errorf("unmarshal activity payload: %w", err)
	}

	return payload, nil
}

func toDomainActivity(row sqlc.Activity) (domainactivity.Activity, error) {
	payload, err := unmarshalPayload(row.Payload)
	if err != nil {
		return domainactivity.Activity{}, err
	}

	return domainactivity.Activity{
		ID:          uuidFromPgtype(row.ID),
		ActorUserID: uuidFromPgtype(row.ActorUserID),
		ViaAgent:    row.ViaAgent,
		Kind:        domainactivity.Kind(row.Kind),
		GroupID:     uuidFromPgtype(row.GroupID),
		ExpenseID:   uuidFromPgtype(row.ExpenseID),
		Payload:     payload,
		CreatedAt:   timeFromPgtype(row.CreatedAt),
	}, nil
}
