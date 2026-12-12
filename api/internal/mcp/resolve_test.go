package mcp

import (
	"context"
	"fmt"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestResolverPerson(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		ref     string
		friends []domainuser.User
		want    domainuser.User
		wantErr string
	}{
		{name: "me", ref: "me", want: testActor()},
		{name: "me ignores case", ref: "ME", want: testActor()},
		{name: "id", ref: testSamID.String(), friends: []domainuser.User{testSam()}, want: testSam()},
		{name: "own id", ref: testActorID.String(), want: testActor()},
		{name: "name ignores case", ref: "sam chen", friends: []domainuser.User{testSam(), testJo()}, want: testSam()},
		{name: "name trims whitespace", ref: "  Sam Chen ", friends: []domainuser.User{testSam()}, want: testSam()},
		{name: "email", ref: "SAM@example.com", friends: []domainuser.User{testSam()}, want: testSam()},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			people := NewPeopleServiceMock(t)
			if test.friends != nil {
				people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
					Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
				people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
					Return(peopleservice.ListKnownPeopleOutput{People: test.friends}, nil)
			}
			resolver := newResolver(testActor(), people, nil)

			got, err := resolver.person(context.Background(), test.ref)
			require.NoError(t, err)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("person(%q) mismatch (-want +got):\n%s", test.ref, diff)
			}
		})
	}
}

func TestResolverPersonErrors(t *testing.T) {
	t.Parallel()

	sam := testSam()
	samLee := domainuser.User{ID: testJoID, Name: "Sam Lee", Email: "lee@example.com"}

	tests := []struct {
		name    string
		ref     string
		friends []domainuser.User
		wantErr string
	}{
		{
			name:    "ambiguous name lists both candidates",
			ref:     "Sam Chen",
			friends: []domainuser.User{sam, {ID: testJoID, Name: "Sam Chen"}},
			wantErr: "person \"Sam Chen\" is ambiguous: Sam Chen (" + testSamID.String() + "), Sam Chen (" + testJoID.String() + "); use the id",
		},
		{
			name:    "missing name suggests the closest",
			ref:     "Sam Chn",
			friends: []domainuser.User{sam, testJo()},
			wantErr: "person \"Sam Chn\" not found; closest names: Sam Chen (" + testSamID.String() + "), Jo Park (" + testJoID.String() + ")",
		},
		{
			name:    "unknown id lists who you know",
			ref:     testGrandmaID.String(),
			friends: []domainuser.User{sam},
			wantErr: "person \"" + testGrandmaID.String() + "\" not found; you know these people: Sam Chen (" + testSamID.String() + ")",
		},
		{
			name:    "empty reference",
			ref:     " ",
			wantErr: "person is required: pass \"me\", a person id, a name or an email",
		},
		{
			name:    "nothing known points at add_friend",
			ref:     "Sam",
			friends: []domainuser.User{},
			wantErr: "person \"Sam\" not found: you have no friends or group co-members yet, add one with add_friend or create a group",
		},
		{
			name:    "prefix beats a farther name",
			ref:     "Sam",
			friends: []domainuser.User{samLee, sam},
			wantErr: "person \"Sam\" not found; closest names: Sam Chen (" + testSamID.String() + "), Sam Lee (" + testJoID.String() + ")",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			people := NewPeopleServiceMock(t)
			if test.ref != " " {
				people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
					Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
				people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
					Return(peopleservice.ListKnownPeopleOutput{People: test.friends}, nil).Maybe()
			}
			resolver := newResolver(testActor(), people, nil)

			_, err := resolver.person(context.Background(), test.ref)
			require.EqualError(t, err, test.wantErr)
		})
	}
}

func TestResolverPersonCachesPool(t *testing.T) {
	t.Parallel()

	people := NewPeopleServiceMock(t)
	people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam(), testJo()}}, nil).Once()
	resolver := newResolver(testActor(), people, nil)

	for _, ref := range []string{"Sam Chen", testJoID.String(), "jo@example.com"} {
		_, err := resolver.person(context.Background(), ref)
		require.NoError(t, err)
	}
}

func TestResolverGroup(t *testing.T) {
	t.Parallel()

	lisbon := domaingroup.Group{
		ID:              testGroupID,
		Name:            "Lisbon trip",
		Kind:            domaingroup.KindTrip,
		DefaultCurrency: "EUR",
		Members:         []domaingroup.Member{{User: testActor()}, {User: testSam()}},
	}
	flat := domaingroup.Group{ID: testJoID, Name: "Flat 4", Kind: domaingroup.KindHome, DefaultCurrency: "USD"}
	groups := []domaingroup.Group{lisbon, flat}

	tests := []struct {
		name    string
		ref     string
		want    domaingroup.Group
		wantErr string
	}{
		{name: "by id", ref: testGroupID.String(), want: lisbon},
		{name: "by name", ref: "lisbon TRIP", want: lisbon},
		{
			name:    "missing",
			ref:     "Lisbon trip 2",
			wantErr: "group \"Lisbon trip 2\" not found; closest names: Lisbon trip (" + testGroupID.String() + "), Flat 4 (" + testJoID.String() + ")",
		},
		{
			name:    "unknown id",
			ref:     testGrandmaID.String(),
			wantErr: "group \"" + testGrandmaID.String() + "\" not found; your groups: Lisbon trip (" + testGroupID.String() + "), Flat 4 (" + testJoID.String() + ")",
		},
		{name: "empty", wantErr: "group is required: pass a group id or name; call list_groups to see them"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			groupService := NewGroupServiceMock(t)
			if test.ref != "" {
				groupService.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
					Return(groupservice.ListGroupsOutput{Groups: groups}, nil)
			}
			resolver := newResolver(testActor(), nil, groupService)

			got, err := resolver.group(context.Background(), test.ref)
			if test.wantErr != "" {
				require.EqualError(t, err, test.wantErr)
				return
			}
			require.NoError(t, err)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("group(%q) mismatch (-want +got):\n%s", test.ref, diff)
			}
		})
	}
}

func TestResolverGroupAmbiguous(t *testing.T) {
	t.Parallel()

	first := domaingroup.Group{ID: testGroupID, Name: "Trip", DefaultCurrency: "EUR"}
	second := domaingroup.Group{ID: testJoID, Name: "Trip", DefaultCurrency: "USD"}
	groupService := NewGroupServiceMock(t)
	groupService.EXPECT().ListGroups(mock.Anything, mock.Anything).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{first, second}}, nil)
	resolver := newResolver(testActor(), nil, groupService)

	_, err := resolver.group(context.Background(), "trip")
	require.EqualError(t, err, "group \"trip\" is ambiguous: Trip ("+testGroupID.String()+"), Trip ("+testJoID.String()+"); use the id")
}

func TestCategory(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		ref     string
		want    domaincategory.ID
		wantErr string
	}{
		{name: "by id", ref: "dining", want: domaincategory.Dining},
		{name: "by label", ref: "Dining", want: domaincategory.Dining},
		{name: "label ignores case", ref: "GROCERIES", want: domaincategory.Groceries},
		{name: "section labels are not categories", ref: "food", wantErr: "category \"food\" not found; closest labels: "},
		{name: "empty", wantErr: "category is required: call list_categories to see them"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := category(test.ref)
			if test.wantErr != "" {
				require.Error(t, err)
				require.Contains(t, err.Error(), test.wantErr)
				return
			}
			require.NoError(t, err)
			if diff := cmp.Diff(test.want, got.ID); diff != "" {
				t.Errorf("category(%q) mismatch (-want +got):\n%s", test.ref, diff)
			}
		})
	}
}

func TestMatchScoreRanksPrefixSubstringThenDistance(t *testing.T) {
	t.Parallel()

	require.Equal(t, 0, matchScore("sam chen", "sam chen"))
	require.Equal(t, 1, matchScore("sam", "Sam Chen"))
	require.Equal(t, 2, matchScore("chen", "Sam Chen"))
	require.Equal(t, 3+4, matchScore("abcd", "wxyz"))
	require.Less(t, matchScore("chen", "Sam Chen"), matchScore("chen", "Zed"))
}

func TestRenderClosestLimitsCandidates(t *testing.T) {
	t.Parallel()

	candidates := []candidate{
		{name: "Alpha"},
		{name: "Beta"},
		{name: "Gamma"},
		{name: "Delta"},
		{name: "Epsilon"},
		{name: "Zeta"},
	}

	got := renderClosest("a", candidates)
	require.Len(t, got, ClosestLimit)
	if diff := cmp.Diff([]string{"Alpha", "Beta", "Delta", "Gamma", "Zeta"}, got); diff != "" {
		t.Errorf("renderClosest mismatch (-want +got):\n%s", diff)
	}
}

func TestLevenshtein(t *testing.T) {
	t.Parallel()

	tests := []struct {
		first  string
		second string
		want   int
	}{
		{first: "", second: "", want: 0},
		{first: "abc", second: "", want: 3},
		{first: "", second: "abc", want: 3},
		{first: "sam", second: "sam", want: 0},
		{first: "sam", second: "sma", want: 2},
		{first: "kitten", second: "sitting", want: 3},
		{first: "josé", second: "jose", want: 1},
	}
	for _, test := range tests {
		t.Run(test.first+"-"+test.second, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, test.want, levenshtein(test.first, test.second))
		})
	}
}

func TestResolverPersonResolvesBeyondSearchLimit(t *testing.T) {
	t.Parallel()

	pool := make([]domainuser.User, 0, 25)
	for i := range 25 {
		pool = append(pool, domainuser.User{
			ID:   uuid.MustParse(fmt.Sprintf("0195df03-b401-7000-8000-0000000a01%02d", i)),
			Name: fmt.Sprintf("Person %02d", i),
		})
	}
	people := NewPeopleServiceMock(t)
	people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: pool}, nil)
	resolver := newResolver(testActor(), people, nil)

	got, err := resolver.person(context.Background(), "Person 24")
	require.NoError(t, err)
	require.Equal(t, pool[24], got)
}
