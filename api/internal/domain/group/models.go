// Package group defines ChipIn groups: a named set of people who share costs,
// with a default currency, a default split and an invite link.
package group

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

const MaxNameLength = 80

type Kind string

const (
	KindHome   Kind = "home"
	KindTrip   Kind = "trip"
	KindCouple Kind = "couple"
	KindOther  Kind = "other"
)

func (k Kind) Valid() bool {
	switch k {
	case KindHome, KindTrip, KindCouple, KindOther:
		return true
	default:
		return false
	}
}

// ParseKind validates a wire kind. An empty value means the default, other.
func ParseKind(raw string) (Kind, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return KindOther, nil
	}

	kind := Kind(trimmed)
	if !kind.Valid() {
		return "", fmt.Errorf("%w: %q", ErrInvalidKind, raw)
	}

	return kind, nil
}

// Member is one current group member together with their default split weight.
// A nil weight means the group's default split is equal.
type Member struct {
	User          domainuser.User
	DefaultWeight *int32
	JoinedAt      time.Time
}

type Group struct {
	ID              uuid.UUID
	Name            string
	Kind            Kind
	DefaultCurrency money.Currency
	SimplifyDebts   bool
	InviteToken     string
	CreatedByUserID uuid.UUID
	ArchivedAt      *time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
	Members         []Member
}

// Validated normalizes the group's fields and returns the validation error the
// API turns into a 422.
func (g Group) Validated() (Group, error) {
	name, err := NormalizeName(g.Name)
	if err != nil {
		return Group{}, err
	}
	g.Name = name

	kind, err := ParseKind(string(g.Kind))
	if err != nil {
		return Group{}, err
	}
	g.Kind = kind

	currency, err := money.ParseCurrency(string(g.DefaultCurrency))
	if err != nil {
		return Group{}, fmt.Errorf("%w: %s", ErrInvalidCurrency, g.DefaultCurrency)
	}
	g.DefaultCurrency = currency

	seen := make(map[uuid.UUID]struct{}, len(g.Members))
	for _, member := range g.Members {
		if member.User.ID == uuid.Nil {
			return Group{}, fmt.Errorf("%w: person id is required", ErrInvalidMember)
		}
		if _, exists := seen[member.User.ID]; exists {
			return Group{}, fmt.Errorf("%w: person is listed twice", ErrInvalidMember)
		}
		seen[member.User.ID] = struct{}{}
		if member.DefaultWeight != nil && *member.DefaultWeight <= 0 {
			return Group{}, fmt.Errorf("%w: weight must be positive", ErrInvalidWeight)
		}
	}

	return g, nil
}

// NormalizeName trims a group name and enforces the same 1..80 character bound
// as the groups.name CHECK.
func NormalizeName(raw string) (string, error) {
	name := strings.TrimSpace(raw)
	if name == "" || utf8.RuneCountInString(name) > MaxNameLength {
		return "", fmt.Errorf("%w: name must be between 1 and %d characters", ErrInvalidName, MaxNameLength)
	}

	return name, nil
}

func (g Group) IsArchived() bool {
	return g.ArchivedAt != nil
}

func (g Group) Member(personID uuid.UUID) (Member, bool) {
	for _, member := range g.Members {
		if member.User.ID == personID {
			return member, true
		}
	}

	return Member{}, false
}

func (g Group) IsMember(personID uuid.UUID) bool {
	_, ok := g.Member(personID)

	return ok
}

func (g Group) MemberIDs() []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(g.Members))
	for _, member := range g.Members {
		ids = append(ids, member.User.ID)
	}

	return ids
}

func (g Group) LiveMembers() []Member {
	members := make([]Member, 0, len(g.Members))
	for _, member := range g.Members {
		if !member.User.IsDeleted() {
			members = append(members, member)
		}
	}

	return members
}

type DefaultSplitParticipant struct {
	PersonID uuid.UUID
	Weight   *int32
}

type DefaultSplit struct {
	Method       domainsplit.Method
	Participants []DefaultSplitParticipant
}

func (g Group) smallestLiveWeight() (int32, bool) {
	var smallest int32
	found := false
	for _, member := range g.LiveMembers() {
		if member.DefaultWeight == nil || *member.DefaultWeight <= 0 {
			continue
		}
		if !found || *member.DefaultWeight < smallest {
			smallest = *member.DefaultWeight
			found = true
		}
	}

	return smallest, found
}

// NewMemberWeight is the default weight a new live member starts with: the
// smallest positive weight among live members, or nil in an equal-split group.
func (g Group) NewMemberWeight() *int32 {
	smallest, found := g.smallestLiveWeight()
	if !found {
		return nil
	}

	return &smallest
}

// EffectiveWeight is the weight the default split uses for a person: nil for
// a deleted person or in an equal-split group, else their stored positive
// weight or the smallest live weight.
func (g Group) EffectiveWeight(personID uuid.UUID) *int32 {
	for _, participant := range g.DefaultSplit().Participants {
		if participant.PersonID == personID {
			return participant.Weight
		}
	}

	return nil
}

func (g Group) DefaultSplit() DefaultSplit {
	live := g.LiveMembers()
	smallest, found := g.smallestLiveWeight()
	if !found {
		participants := make([]DefaultSplitParticipant, 0, len(live))
		for _, member := range live {
			participants = append(participants, DefaultSplitParticipant{PersonID: member.User.ID})
		}

		return DefaultSplit{Method: domainsplit.MethodEqual, Participants: participants}
	}
	participants := make([]DefaultSplitParticipant, 0, len(live))
	for _, member := range live {
		weight := smallest
		if member.DefaultWeight != nil && *member.DefaultWeight > 0 {
			weight = *member.DefaultWeight
		}
		resolved := weight
		participants = append(participants, DefaultSplitParticipant{PersonID: member.User.ID, Weight: &resolved})
	}

	return DefaultSplit{Method: domainsplit.MethodShares, Participants: participants}
}

func (g Group) InviteURL(publicAppOrigin string) string {
	origin := strings.TrimRight(strings.TrimSpace(publicAppOrigin), "/")

	return origin + "/join/" + g.InviteToken
}

type MemberWeight struct {
	PersonID uuid.UUID
	Weight   int32
}

// Update carries a full group row plus the optional default weight replacement.
// A nil DefaultWeights leaves member weights alone; a non-nil empty slice makes
// the default split equal again.
type Update struct {
	ID              uuid.UUID
	Name            string
	Kind            Kind
	DefaultCurrency money.Currency
	SimplifyDebts   bool
	DefaultWeights  *[]MemberWeight
	ActorUserID     uuid.UUID
	ViaAgent        bool
	ChangedFields   []string
	UpdatedAt       time.Time
}

type ArchiveUpdate struct {
	ID          uuid.UUID
	ArchivedAt  *time.Time
	ActorUserID uuid.UUID
	ViaAgent    bool
	UpdatedAt   time.Time
}

type RotateInvite struct {
	GroupID     uuid.UUID
	InviteToken string
	ActorUserID uuid.UUID
	ViaAgent    bool
	UpdatedAt   time.Time
}

type MemberAdd struct {
	GroupID     uuid.UUID
	Person      domainuser.User
	ActorUserID uuid.UUID
	ViaAgent    bool
	JoinedAt    time.Time
}

type MemberRemove struct {
	GroupID     uuid.UUID
	Person      domainuser.User
	ActorUserID uuid.UUID
	ViaAgent    bool
	RemovedAt   time.Time
}

type Join struct {
	GroupID     uuid.UUID
	Person      domainuser.User
	ActorUserID uuid.UUID
	ViaAgent    bool
	JoinedAt    time.Time
}

// Claim merges a name-only placeholder into the claimer in one transaction.
type Claim struct {
	GroupID       uuid.UUID
	ClaimerID     uuid.UUID
	PlaceholderID uuid.UUID
	ActorUserID   uuid.UUID
	ViaAgent      bool
	ClaimedAt     time.Time
}

// NewInviteToken returns 32 random bytes encoded with base64url, which is the
// opaque token in a group's invite link.
func NewInviteToken() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate invite token: %w", err)
	}

	return base64.RawURLEncoding.EncodeToString(raw), nil
}
