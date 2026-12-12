package mcp

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
)

const ClosestLimit = 5

const MeAlias = "me"

type candidate struct {
	id   uuid.UUID
	name string
}

func (c candidate) String() string {
	if c.id == uuid.Nil {
		return c.name
	}

	return c.name + " (" + c.id.String() + ")"
}

// resolver turns the references tools accept into domain objects: people by id,
// "me", exact case-insensitive name or email; groups by id or name; categories
// by id or label. It caches the people it can resolve and the caller's groups
// for one tool call, so a tool that resolves several names queries each source
// once.
type resolver struct {
	actor         domainuser.User
	people        PeopleService
	groups        GroupService
	known         map[uuid.UUID]domainuser.User
	pool          []domainuser.User
	loaded        bool
	friends       []domainuser.User
	friendsLoaded bool
	groupsByUser  []domaingroup.Group
	groupsLoaded  bool
}

func newResolver(actor domainuser.User, people PeopleService, groups GroupService) *resolver {
	r := &resolver{
		actor:  actor,
		people: people,
		groups: groups,
		known:  map[uuid.UUID]domainuser.User{actor.ID: actor},
	}

	return r
}

func (r *resolver) remember(users ...domainuser.User) {
	for _, user := range users {
		if user.ID != uuid.Nil {
			r.known[user.ID] = user
		}
	}
}

func (r *resolver) knownPerson(id uuid.UUID) (domainuser.User, bool) {
	user, ok := r.known[id]

	return user, ok
}

// personPool is everyone the caller can name by name or email: the same set
// the REST person search returns, their friends plus their current
// co-members, without the search's row cap.
func (r *resolver) personPool(ctx context.Context) ([]domainuser.User, error) {
	if r.loaded {
		return r.pool, nil
	}
	if r.people == nil {
		return nil, fmt.Errorf("resolve person: people service is not configured")
	}
	result, err := r.people.ListKnownPeople(ctx, peopleservice.ListKnownPeopleInput{UserID: r.actor.ID})
	if err != nil {
		return nil, err
	}
	r.pool = result.People
	r.loaded = true
	r.remember(result.People...)

	return r.pool, nil
}

// deletedFriend looks an id up in the friend list, loaded lazily once: a
// deleted friend is outside the known-people pool, but a payment to them
// still works.
func (r *resolver) deletedFriend(ctx context.Context, id uuid.UUID) (domainuser.User, bool, error) {
	if !r.friendsLoaded {
		result, err := r.people.ListFriends(ctx, peopleservice.ListFriendsInput{UserID: r.actor.ID})
		if err != nil {
			return domainuser.User{}, false, err
		}
		r.friends = result.Friends
		r.friendsLoaded = true
		r.remember(result.Friends...)
	}
	for _, friend := range r.friends {
		if friend.ID == id && friend.IsDeleted() {
			return friend, true, nil
		}
	}

	return domainuser.User{}, false, nil
}

func (r *resolver) person(ctx context.Context, ref string) (domainuser.User, error) {
	trimmed := strings.TrimSpace(ref)
	if trimmed == "" {
		return domainuser.User{}, badArgErrorf("person is required: pass \"me\", a person id, a name or an email")
	}
	if strings.EqualFold(trimmed, MeAlias) {
		return r.actor, nil
	}
	if id, parseErr := uuid.Parse(trimmed); parseErr == nil {
		if id == r.actor.ID {
			return r.actor, nil
		}
		pool, poolErr := r.personPool(ctx)
		if poolErr != nil {
			return domainuser.User{}, poolErr
		}
		for _, friend := range pool {
			if friend.ID == id {
				return friend, nil
			}
		}
		deleted, found, fallbackErr := r.deletedFriend(ctx, id)
		if fallbackErr != nil {
			return domainuser.User{}, fallbackErr
		}
		if found {
			return deleted, nil
		}
		candidates := make([]string, 0, len(pool))
		for _, friend := range pool {
			candidates = append(candidates, candidate{id: friend.ID, name: friend.Name}.String())
		}
		if len(candidates) == 0 {
			return domainuser.User{}, badArgErrorf("person %q not found: you have no friends or group co-members yet, add one with add_friend or create a group", trimmed)
		}

		return domainuser.User{}, badArgErrorf("person %q not found; you know these people: %s", trimmed, strings.Join(limitStrings(candidates, ClosestLimit), ", "))
	}

	pool, err := r.personPool(ctx)
	if err != nil {
		return domainuser.User{}, err
	}
	matches := make([]domainuser.User, 0, 2)
	for _, friend := range append([]domainuser.User{r.actor}, pool...) {
		if strings.EqualFold(strings.TrimSpace(friend.Name), trimmed) || (friend.Email != "" && strings.EqualFold(strings.TrimSpace(friend.Email), trimmed)) {
			matches = append(matches, friend)
		}
	}
	switch len(matches) {
	case 0:
		names := make([]candidate, 0, len(pool))
		for _, friend := range pool {
			names = append(names, candidate{id: friend.ID, name: friend.Name})
		}
		if len(names) == 0 {
			return domainuser.User{}, badArgErrorf("person %q not found: you have no friends or group co-members yet, add one with add_friend or create a group", trimmed)
		}

		return domainuser.User{}, badArgErrorf("person %q not found; closest names: %s", trimmed, strings.Join(renderClosest(trimmed, names), ", "))
	case 1:
		return matches[0], nil
	default:
		candidates := make([]string, 0, len(matches))
		for _, match := range matches {
			candidates = append(candidates, candidate{id: match.ID, name: match.Name}.String())
		}

		return domainuser.User{}, badArgErrorf("person %q is ambiguous: %s; use the id", trimmed, strings.Join(candidates, ", "))
	}
}

// groupList is the caller's groups, archived ones included so a group can still
// be named after it is archived.
func (r *resolver) groupList(ctx context.Context) ([]domaingroup.Group, error) {
	if r.groupsLoaded {
		return r.groupsByUser, nil
	}
	if r.groups == nil {
		return nil, fmt.Errorf("resolve group: group service is not configured")
	}
	result, err := r.groups.ListGroups(ctx, groupservice.ListGroupsInput{UserID: r.actor.ID, IncludeArchived: true})
	if err != nil {
		return nil, err
	}
	r.groupsByUser = result.Groups
	r.groupsLoaded = true

	return r.groupsByUser, nil
}

func (r *resolver) group(ctx context.Context, ref string) (domaingroup.Group, error) {
	trimmed := strings.TrimSpace(ref)
	if trimmed == "" {
		return domaingroup.Group{}, badArgErrorf("group is required: pass a group id or name; call list_groups to see them")
	}
	groups, err := r.groupList(ctx)
	if err != nil {
		return domaingroup.Group{}, err
	}
	if id, parseErr := uuid.Parse(trimmed); parseErr == nil {
		for _, group := range groups {
			if group.ID == id {
				r.rememberGroup(group)

				return group, nil
			}
		}

		return domaingroup.Group{}, badArgErrorf("group %q not found; your groups: %s", trimmed, strings.Join(groupNames(groups, ClosestLimit, true), ", "))
	}

	matches := make([]domaingroup.Group, 0, 2)
	for _, group := range groups {
		if strings.EqualFold(strings.TrimSpace(group.Name), trimmed) {
			matches = append(matches, group)
		}
	}
	switch len(matches) {
	case 0:
		names := make([]candidate, 0, len(groups))
		for _, group := range groups {
			names = append(names, candidate{id: group.ID, name: group.Name})
		}

		return domaingroup.Group{}, badArgErrorf("group %q not found; closest names: %s", trimmed, strings.Join(renderClosest(trimmed, names), ", "))
	case 1:
		r.rememberGroup(matches[0])

		return matches[0], nil
	default:
		candidates := make([]string, 0, len(matches))
		for _, match := range matches {
			candidates = append(candidates, candidate{id: match.ID, name: match.Name}.String())
		}

		return domaingroup.Group{}, badArgErrorf("group %q is ambiguous: %s; use the id", trimmed, strings.Join(candidates, ", "))
	}
}

func (r *resolver) rememberGroup(group domaingroup.Group) {
	for _, member := range group.Members {
		r.remember(member.User)
	}
}

func category(ref string) (domaincategory.Category, error) {
	trimmed := strings.TrimSpace(ref)
	if trimmed == "" {
		return domaincategory.Category{}, badArgErrorf("category is required: call list_categories to see them")
	}
	all := domaincategory.All()
	matches := make([]domaincategory.Category, 0, 2)
	for _, entry := range all {
		if strings.EqualFold(string(entry.ID), trimmed) || strings.EqualFold(entry.Label, trimmed) {
			matches = append(matches, entry)
		}
	}
	switch len(matches) {
	case 0:
		names := make([]candidate, 0, len(all))
		for _, entry := range all {
			names = append(names, candidate{name: entry.Label})
		}

		return domaincategory.Category{}, badArgErrorf("category %q not found; closest labels: %s", trimmed, strings.Join(renderClosest(trimmed, names), ", "))
	case 1:
		return matches[0], nil
	default:
		labels := make([]string, 0, len(matches))
		for _, match := range matches {
			labels = append(labels, match.Label+" ("+string(match.ID)+")")
		}

		return domaincategory.Category{}, badArgErrorf("category %q is ambiguous: %s; use the id", trimmed, strings.Join(labels, ", "))
	}
}

func groupNames(groups []domaingroup.Group, limit int, withMembers bool) []string {
	names := make([]string, 0, min(limit, len(groups)))
	for _, group := range groups {
		if len(names) == limit {
			break
		}
		label := group.Name
		if withMembers {
			label += " (" + group.ID.String() + ")"
		}
		names = append(names, label)
	}

	return names
}

func limitStrings(values []string, limit int) []string {
	if len(values) <= limit {
		return values
	}

	return values[:limit]
}

// renderClosest ranks candidates against a misspelt reference and renders the
// best few as "Name (id)".
func renderClosest(ref string, candidates []candidate) []string {
	type scored struct {
		candidate candidate
		score     int
	}
	ranked := make([]scored, 0, len(candidates))
	for _, entry := range candidates {
		ranked = append(ranked, scored{candidate: entry, score: matchScore(ref, entry.name)})
	}
	slices.SortStableFunc(ranked, func(a, b scored) int {
		if a.score != b.score {
			return a.score - b.score
		}

		return strings.Compare(strings.ToLower(a.candidate.name), strings.ToLower(b.candidate.name))
	})
	out := make([]string, 0, min(ClosestLimit, len(ranked)))
	for _, entry := range ranked {
		if len(out) == ClosestLimit {
			break
		}
		out = append(out, entry.candidate.String())
	}
	if len(out) == 0 {
		return []string{"none"}
	}

	return out
}

// matchScore ranks a candidate against a reference: prefix and substring hits
// first, then the edit distance.
func matchScore(ref, value string) int {
	query := strings.ToLower(strings.TrimSpace(ref))
	lowered := strings.ToLower(strings.TrimSpace(value))
	switch {
	case lowered == query:
		return 0
	case strings.HasPrefix(lowered, query):
		return 1
	case strings.Contains(lowered, query):
		return 2
	default:
		return 3 + levenshtein(query, lowered)
	}
}

// levenshtein is the edit distance between two strings, counted in runes so
// accented names rank like their spelling.
func levenshtein(a, b string) int {
	first := []rune(a)
	second := []rune(b)
	if len(first) == 0 {
		return len(second)
	}
	if len(second) == 0 {
		return len(first)
	}
	previous := make([]int, len(second)+1)
	current := make([]int, len(second)+1)
	for j := range previous {
		previous[j] = j
	}
	for i := 1; i <= len(first); i++ {
		current[0] = i
		for j := 1; j <= len(second); j++ {
			cost := 1
			if first[i-1] == second[j-1] {
				cost = 0
			}
			current[j] = min(previous[j]+1, current[j-1]+1, previous[j-1]+cost)
		}
		previous, current = current, previous
	}

	return previous[len(second)]
}
