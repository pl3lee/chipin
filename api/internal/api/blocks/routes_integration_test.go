//go:build integration

package blocks_test

import (
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/api/me"
	"github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/stretchr/testify/require"
	"net/http"
	"testing"
)

func TestBlocksCRUDAndValidation(t *testing.T) {
	t.Parallel()
	s := apitest.NewServer(t, apitest.WithLocalAuthBypass())
	var me meapi.MeResponseBody
	resp := s.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, 200, resp.StatusCode)
	token := resp.Header.Get("Authorization")
	caller := uuid.MustParse(me.ID)
	groupID, placeholder, stranger, deleted, known := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	_, err := s.Pool().Exec(t.Context(), `INSERT INTO groups(id,name,default_currency,invite_token,created_by_user_id) VALUES($1,'Blocks','USD',$2,$3)`, groupID, uuid.NewString(), caller)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2)`, groupID, caller)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO users(id,name) VALUES($1,'Placeholder'),($2,'Stranger'),($3,'Deleted user'),($4,'Known person')`, placeholder, stranger, deleted, known)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `UPDATE users SET deleted_at=NOW() WHERE id=$1`, deleted)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2)`, groupID, placeholder)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2)`, groupID, known)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO sign_in_identities(id,user_id,provider,subject,created_at,updated_at) VALUES($1,$2,'google',$3,NOW(),NOW())`, uuid.New(), known, "known-"+known.String())
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO sign_in_identities(id,user_id,provider,subject,created_at,updated_at) VALUES($1,$2,'google',$3,NOW(),NOW())`, uuid.New(), stranger, "stranger-"+stranger.String())
	require.NoError(t, err)
	var problem shared.ErrorModel
	for _, id := range []uuid.UUID{caller, placeholder, deleted} {
		resp = s.RequestJSON(t, nil, http.MethodPost, "/v1/blocks", map[string]string{"person_id": id.String()}, &problem, apitest.WithHeader("Authorization", token))
		require.Equal(t, 422, resp.StatusCode)
	}
	resp = s.RequestJSON(t, nil, http.MethodPost, "/v1/blocks", map[string]string{"person_id": stranger.String()}, &problem, apitest.WithHeader("Authorization", token))
	require.Equal(t, 404, resp.StatusCode)
	for i := 0; i < 2; i++ {
		resp = s.RequestJSON(t, nil, http.MethodPost, "/v1/blocks", map[string]string{"person_id": known.String()}, nil, apitest.WithHeader("Authorization", token))
		require.Equal(t, 204, resp.StatusCode)
	}
	var listing struct {
		Blocked []struct {
			ID string `json:"id"`
		} `json:"blocked"`
	}
	resp = s.RequestJSON(t, nil, http.MethodGet, "/v1/blocks", nil, &listing, apitest.WithHeader("Authorization", token))
	require.Equal(t, 200, resp.StatusCode)
	require.Len(t, listing.Blocked, 1)
	require.Equal(t, known.String(), listing.Blocked[0].ID)
	for i := 0; i < 2; i++ {
		resp = s.RequestJSON(t, nil, http.MethodDelete, "/v1/blocks/"+known.String(), nil, nil, apitest.WithHeader("Authorization", token))
		require.Equal(t, 204, resp.StatusCode)
	}
}

func TestAccountDeletionRemovesOutgoingBlocksAndKeepsIncoming(t *testing.T) {
	t.Parallel()
	s := apitest.NewServer(t, apitest.WithLocalAuthBypass())
	var me meapi.MeResponseBody
	resp := s.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, 200, resp.StatusCode)
	blocker := uuid.MustParse(me.ID)
	target, incoming := uuid.New(), uuid.New()
	_, err := s.Pool().Exec(t.Context(), `INSERT INTO users(id,name) VALUES($1,'Target'),($2,'Incoming blocker')`, target, incoming)
	require.NoError(t, err)
	_, err = s.Pool().Exec(t.Context(), `INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2),($3,$1)`, blocker, target, incoming)
	require.NoError(t, err)
	resp = s.RequestJSON(t, nil, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil, apitest.WithHeader("Authorization", resp.Header.Get("Authorization")))
	require.Equal(t, 204, resp.StatusCode)
	var outgoing, incomingCount int
	require.NoError(t, s.Pool().QueryRow(t.Context(), `SELECT count(*) FROM blocks WHERE blocker_id=$1`, blocker).Scan(&outgoing))
	require.NoError(t, s.Pool().QueryRow(t.Context(), `SELECT count(*) FROM blocks WHERE blocker_id=$1 AND blocked_id=$2`, incoming, blocker).Scan(&incomingCount))
	require.Zero(t, outgoing)
	require.Equal(t, 1, incomingCount)
}
