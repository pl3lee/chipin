package auth

import (
	"sync"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
)

// oauthState is what one sign-in carries from start to callback: the group
// invite it followed, the web app's return state, and the nonce that binds an
// Apple identity token to this request. A connect carries the intent it is
// finishing instead, and never signs anyone in.
type oauthState struct {
	connect  *connectRequest
	invite   string
	nonce    string
	webState string
}

// connectRequest is the connect round trip this browser is in the middle of. The
// intent itself lives in the store and is what authorizes the change; this copy
// tells the callback where to send the result, even once the intent has expired.
type connectRequest struct {
	intentID    uuid.UUID
	provider    domainidentity.Provider
	appRedirect string
	appState    string
}

type oauthStateStore struct {
	ttl    time.Duration
	mu     sync.Mutex
	now    func() time.Time
	values map[string]oauthStateValue
}

type oauthStateValue struct {
	expiresAt time.Time
	state     oauthState
}

func newOAuthStateStore(ttl time.Duration) *oauthStateStore {
	return &oauthStateStore{
		ttl:    ttl,
		now:    time.Now,
		values: make(map[string]oauthStateValue),
	}
}

func (s *oauthStateStore) Store(state string, value oauthState) {
	if state == "" {
		return
	}

	now := s.now()

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneLocked(now)
	s.values[state] = oauthStateValue{
		expiresAt: now.Add(s.ttl),
		state:     value,
	}
}

func (s *oauthStateStore) Consume(state string) (oauthState, bool) {
	if state == "" {
		return oauthState{}, false
	}

	now := s.now()

	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneLocked(now)

	value, ok := s.values[state]
	if !ok || !value.expiresAt.After(now) {
		delete(s.values, state)
		return oauthState{}, false
	}

	delete(s.values, state)
	return value.state, true
}

func (s *oauthStateStore) pruneLocked(now time.Time) {
	for state, value := range s.values {
		if !value.expiresAt.After(now) {
			delete(s.values, state)
		}
	}
}
