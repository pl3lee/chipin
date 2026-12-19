package persontransport_test

import (
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	"github.com/stretchr/testify/require"
)

func TestNew(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000050001")
	email := "sam@example.com"

	require.Empty(t, cmp.Diff(persontransport.Person{
		ID: userID.String(), Name: "Sam Chen", Email: &email, AvatarURL: "https://images.example.test/sam.png", IsPlaceholder: false,
	}, persontransport.New(domainuser.User{
		ID: userID, Name: "Sam Chen", Email: email, AvatarURL: "https://images.example.test/sam.png", HasIdentity: true,
	})))
}

func TestNewPlaceholderHasNoEmail(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000050002")

	require.Empty(t, cmp.Diff(persontransport.Person{
		ID: userID.String(), Name: "Grandma", Email: nil, AvatarURL: "", IsPlaceholder: true,
	}, persontransport.New(domainuser.User{ID: userID, Name: "Grandma"})))
}

func TestNewPtr(t *testing.T) {
	t.Parallel()

	require.Nil(t, persontransport.NewPtr(domainuser.User{}))

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000050003")
	mapped := persontransport.NewPtr(domainuser.User{ID: userID, Name: "Sam", HasIdentity: true})
	require.NotNil(t, mapped)
	require.Equal(t, userID.String(), mapped.ID)
}
