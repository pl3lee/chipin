package group

import (
	"encoding/base64"
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

func TestNewInviteToken(t *testing.T) {
	t.Parallel()

	first, err := NewInviteToken()
	if err != nil {
		t.Fatalf("NewInviteToken() error = %v", err)
	}
	second, err := NewInviteToken()
	if err != nil {
		t.Fatalf("NewInviteToken() error = %v", err)
	}

	raw, err := base64.RawURLEncoding.DecodeString(first)
	if err != nil {
		t.Fatalf("invite token is not base64url: %v", err)
	}
	if len(raw) != 32 {
		t.Fatalf("invite token has %d random bytes, want 32", len(raw))
	}
	if first == second {
		t.Fatal("NewInviteToken() returned the same token twice")
	}
}

func TestGroupInviteURL(t *testing.T) {
	t.Parallel()

	group := Group{InviteToken: "abc"}
	got := group.InviteURL("https://chipin.example/ ")
	want := "https://chipin.example/join/abc"
	if got != want {
		t.Fatalf("InviteURL() = %q, want %q", got, want)
	}
}

func TestGroupValidated(t *testing.T) {
	t.Parallel()

	personID := uuid.MustParse("0195df03-b401-7000-8000-000000000001")
	otherID := uuid.MustParse("0195df03-b401-7000-8000-000000000002")
	weight := int32(2)
	zero := int32(0)
	person := domainuser.User{ID: personID}
	other := domainuser.User{ID: otherID}

	tests := []struct {
		name    string
		input   Group
		want    Group
		wantErr error
	}{
		{
			name: "normalizes fields",
			input: Group{
				Name:            "  Flat  ",
				Kind:            "home",
				DefaultCurrency: "usd",
				Members:         []Member{{User: person, DefaultWeight: &weight}},
			},
			want: Group{
				Name:            "Flat",
				Kind:            KindHome,
				DefaultCurrency: money.Currency("USD"),
				Members:         []Member{{User: person, DefaultWeight: &weight}},
			},
		},
		{
			name:    "blank name",
			input:   Group{Name: "   ", DefaultCurrency: "USD"},
			wantErr: ErrInvalidName,
		},
		{
			name:    "unknown kind",
			input:   Group{Name: "Flat", Kind: "castle", DefaultCurrency: "USD"},
			wantErr: ErrInvalidKind,
		},
		{
			name:    "bad currency",
			input:   Group{Name: "Flat", DefaultCurrency: "US"},
			wantErr: ErrInvalidCurrency,
		},
		{
			name:    "duplicate member",
			input:   Group{Name: "Flat", DefaultCurrency: "USD", Members: []Member{{User: person}, {User: person}}},
			wantErr: ErrInvalidMember,
		},
		{
			name:    "zero weight",
			input:   Group{Name: "Flat", DefaultCurrency: "USD", Members: []Member{{User: person, DefaultWeight: &zero}}},
			wantErr: ErrInvalidWeight,
		},
		{
			name:  "self is not special",
			input: Group{Name: "Flat", DefaultCurrency: "USD", Members: []Member{{User: person}, {User: other}}},
			want:  Group{Name: "Flat", Kind: KindOther, DefaultCurrency: money.Currency("USD"), Members: []Member{{User: person}, {User: other}}},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := test.input.Validated()
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("Validated() error = %v, want %v", err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("Validated() error = %v", err)
			}
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Fatalf("Validated() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestGroupDefaultSplit(t *testing.T) {
	t.Parallel()

	weight := func(value int32) *int32 { return &value }
	live := func(id uuid.UUID) domainuser.User { return domainuser.User{ID: id} }
	deleted := func(id uuid.UUID) domainuser.User {
		return domainuser.User{ID: id, DeletedAt: time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)}
	}
	ids := []uuid.UUID{
		uuid.MustParse("0195df03-b401-7000-8000-000000000001"),
		uuid.MustParse("0195df03-b401-7000-8000-000000000002"),
		uuid.MustParse("0195df03-b401-7000-8000-000000000003"),
	}

	tests := []struct {
		name    string
		members []Member
		want    DefaultSplit
	}{
		{
			name: "no weights is equal over live members",
			members: []Member{
				{User: live(ids[0])},
				{User: live(ids[1])},
				{User: deleted(ids[2]), DefaultWeight: weight(5)},
			},
			want: DefaultSplit{
				Method: domainsplit.MethodEqual,
				Participants: []DefaultSplitParticipant{
					{PersonID: ids[0]},
					{PersonID: ids[1]},
				},
			},
		},
		{
			name: "weights are shares over live members",
			members: []Member{
				{User: live(ids[0]), DefaultWeight: weight(2)},
				{User: live(ids[1]), DefaultWeight: weight(1)},
				{User: deleted(ids[2]), DefaultWeight: weight(1)},
			},
			want: DefaultSplit{
				Method: domainsplit.MethodShares,
				Participants: []DefaultSplitParticipant{
					{PersonID: ids[0], Weight: weight(2)},
					{PersonID: ids[1], Weight: weight(1)},
				},
			},
		},
		{
			name: "member without a weight gets the smallest live weight",
			members: []Member{
				{User: live(ids[0]), DefaultWeight: weight(3)},
				{User: live(ids[1])},
				{User: deleted(ids[2]), DefaultWeight: weight(1)},
			},
			want: DefaultSplit{
				Method: domainsplit.MethodShares,
				Participants: []DefaultSplitParticipant{
					{PersonID: ids[0], Weight: weight(3)},
					{PersonID: ids[1], Weight: weight(3)},
				},
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got := Group{Members: test.members}.DefaultSplit()
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Fatalf("DefaultSplit() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestGroupNewMemberWeight(t *testing.T) {
	t.Parallel()

	weight := func(value int32) *int32 { return &value }
	live := func(id uuid.UUID) domainuser.User { return domainuser.User{ID: id} }
	deleted := func(id uuid.UUID) domainuser.User {
		return domainuser.User{ID: id, DeletedAt: time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)}
	}
	ids := []uuid.UUID{
		uuid.MustParse("0195df03-b401-7000-8000-000000000001"),
		uuid.MustParse("0195df03-b401-7000-8000-000000000002"),
		uuid.MustParse("0195df03-b401-7000-8000-000000000003"),
		uuid.MustParse("0195df03-b401-7000-8000-000000000004"),
	}
	tests := []struct {
		name    string
		members []Member
		want    *int32
	}{
		{name: "no members", want: nil},
		{
			name:    "no weights is equal",
			members: []Member{{User: live(ids[0])}, {User: live(ids[1])}},
		},
		{
			name: "smallest positive live weight, ignoring nulls and deleted",
			members: []Member{
				{User: live(ids[0]), DefaultWeight: weight(3)},
				{User: live(ids[1])},
				{User: live(ids[2]), DefaultWeight: weight(2)},
				{User: deleted(ids[3]), DefaultWeight: weight(1)},
			},
			want: weight(2),
		},
		{
			name: "only a deleted member has a weight",
			members: []Member{
				{User: live(ids[0])},
				{User: deleted(ids[3]), DefaultWeight: weight(1)},
			},
		},
		{
			name: "zero and negative weights do not count",
			members: []Member{
				{User: live(ids[0]), DefaultWeight: weight(0)},
				{User: live(ids[1]), DefaultWeight: weight(-2)},
				{User: live(ids[2]), DefaultWeight: weight(4)},
			},
			want: weight(4),
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.want, Group{Members: test.members}.NewMemberWeight()); diff != "" {
				t.Fatalf("NewMemberWeight() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}
