package session

import (
	"github.com/google/uuid"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
)

func redisSessionKey(tokenHash string) string {
	return "session:" + tokenHash
}

// redisUserSessionsKey indexes one person's session keys, because a session is
// only addressable by its token hash: deleting an account has to find them all.
func redisUserSessionsKey(userID uuid.UUID) string {
	return "user-sessions:" + userID.String()
}

func (r sessionRecord) toDomain() (domainsession.Session, error) {
	id, err := uuid.Parse(r.ID)
	if err != nil {
		return domainsession.Session{}, err
	}

	userID, err := uuid.Parse(r.UserID)
	if err != nil {
		return domainsession.Session{}, err
	}

	return domainsession.Session{
		ID:        id,
		UserID:    userID,
		TokenHash: r.TokenHash,
		ExpiresAt: r.ExpiresAt,
		CreatedAt: r.CreatedAt,
		RevokedAt: r.RevokedAt,
	}, nil
}
