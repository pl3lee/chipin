package oauth

import (
	"fmt"
	"sort"
	"strings"
)

// Scope is one thing a token may do. Read covers GET and HEAD REST calls and the
// MCP read tools; write covers every other REST call and MCP tool.
type Scope string

const (
	ScopeRead  Scope = "api.read"
	ScopeWrite Scope = "api.write"
)

// AllScopes is what a request that names no scope gets.
func AllScopes() ScopeSet {
	return ScopeSet{Read: true, Write: true}
}

// ScopeSet is the set of scopes a grant or a request carries.
type ScopeSet struct {
	Read  bool
	Write bool
}

func NewScopeSet(scopes ...Scope) ScopeSet {
	var set ScopeSet
	for _, scope := range scopes {
		switch scope {
		case ScopeRead:
			set.Read = true
		case ScopeWrite:
			set.Write = true
		}
	}

	return set
}

// ParseScopes reads a space-separated scope parameter. An empty parameter means
// both scopes; a name ChipIn does not know is refused, because silently dropping
// it would grant a token the client did not ask for.
func ParseScopes(raw string) (ScopeSet, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return AllScopes(), nil
	}

	var set ScopeSet
	for _, name := range strings.Fields(trimmed) {
		switch Scope(name) {
		case ScopeRead:
			set.Read = true
		case ScopeWrite:
			set.Write = true
		default:
			return ScopeSet{}, fmt.Errorf("scope %q: %w", name, ErrInvalidScope)
		}
	}

	if set.IsEmpty() {
		return ScopeSet{}, fmt.Errorf("no scope: %w", ErrInvalidScope)
	}

	return set, nil
}

func (s ScopeSet) Has(scope Scope) bool {
	switch scope {
	case ScopeRead:
		return s.Read
	case ScopeWrite:
		return s.Write
	default:
		return false
	}
}

func (s ScopeSet) IsEmpty() bool {
	return !s.Read && !s.Write
}

// IsSubsetOf reports whether every scope in s is also in other.
func (s ScopeSet) IsSubsetOf(other ScopeSet) bool {
	return (!s.Read || other.Read) && (!s.Write || other.Write)
}

// Intersect narrows s to the scopes both sets carry.
func (s ScopeSet) Intersect(other ScopeSet) ScopeSet {
	return ScopeSet{Read: s.Read && other.Read, Write: s.Write && other.Write}
}

// List is the scope names in a stable order, for JSON and the token response.
func (s ScopeSet) List() []string {
	names := make([]string, 0, 2)
	if s.Read {
		names = append(names, string(ScopeRead))
	}
	if s.Write {
		names = append(names, string(ScopeWrite))
	}

	return names
}

// String is the space-separated form a token response carries.
func (s ScopeSet) String() string {
	return strings.Join(s.List(), " ")
}

// SortedScopeNames is every scope ChipIn publishes, in the order discovery lists
// them.
func SortedScopeNames() []string {
	names := AllScopes().List()
	sort.SliceStable(names, func(i, j int) bool { return names[i] < names[j] })

	return names
}
