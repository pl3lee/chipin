package oauth

import (
	"errors"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestParseScopes(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		raw     string
		want    ScopeSet
		wantErr bool
	}{
		{name: "empty means both", raw: "", want: AllScopes()},
		{name: "blank means both", raw: "   ", want: AllScopes()},
		{name: "read", raw: "api.read", want: NewScopeSet(ScopeRead)},
		{name: "write", raw: "api.write", want: NewScopeSet(ScopeWrite)},
		{name: "both in any order", raw: "api.write api.read", want: AllScopes()},
		{name: "duplicates collapse", raw: "api.read api.read", want: NewScopeSet(ScopeRead)},
		{name: "unknown scope", raw: "api.admin", wantErr: true},
		{name: "unknown next to known", raw: "api.read admin", wantErr: true},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := ParseScopes(test.raw)
			if test.wantErr {
				if !errors.Is(err, ErrInvalidScope) {
					t.Fatalf("ParseScopes(%q) err = %v, want ErrInvalidScope", test.raw, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseScopes(%q) err = %v", test.raw, err)
			}
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Fatalf("ParseScopes(%q) mismatch (-want +got):\n%s", test.raw, diff)
			}
		})
	}
}

func TestScopeSetNarrowing(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		set     ScopeSet
		other   ScopeSet
		subset  bool
		narrow  ScopeSet
		list    []string
		display string
	}{
		{
			name:    "both narrow to read",
			set:     AllScopes(),
			other:   NewScopeSet(ScopeRead),
			subset:  false,
			narrow:  NewScopeSet(ScopeRead),
			list:    []string{"api.read"},
			display: "api.read api.write",
		},
		{
			name:    "read is a subset of both",
			set:     NewScopeSet(ScopeRead),
			other:   AllScopes(),
			subset:  true,
			narrow:  NewScopeSet(ScopeRead),
			list:    []string{"api.read"},
			display: "api.read",
		},
		{
			name:    "write is not a subset of read",
			set:     NewScopeSet(ScopeWrite),
			other:   NewScopeSet(ScopeRead),
			subset:  false,
			narrow:  ScopeSet{},
			list:    []string{},
			display: "api.write",
		},
		{
			name:    "both keep both",
			set:     AllScopes(),
			other:   AllScopes(),
			subset:  true,
			narrow:  AllScopes(),
			list:    []string{"api.read", "api.write"},
			display: "api.read api.write",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := test.set.IsSubsetOf(test.other); got != test.subset {
				t.Fatalf("IsSubsetOf = %v, want %v", got, test.subset)
			}
			if diff := cmp.Diff(test.narrow, test.set.Intersect(test.other)); diff != "" {
				t.Fatalf("Intersect mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(test.list, test.narrow.List()); diff != "" {
				t.Fatalf("List mismatch (-want +got):\n%s", diff)
			}
			if got := test.set.String(); got != test.display {
				t.Fatalf("String = %q, want %q", got, test.display)
			}
		})
	}
}

func TestScopeSetHas(t *testing.T) {
	t.Parallel()

	read := NewScopeSet(ScopeRead)
	if !read.Has(ScopeRead) || read.Has(ScopeWrite) {
		t.Fatal("a read scope must have api.read only")
	}
	if read.Has(Scope("api.admin")) {
		t.Fatal("an unknown scope is never held")
	}
	if !AllScopes().Has(ScopeWrite) {
		t.Fatal("both scopes must hold api.write")
	}
}
