//go:build integration

package expense_test

import (
	"encoding/json"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	"github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	"github.com/stretchr/testify/require"
)

func TestItemizedDraftKeepsSharedOptOuts(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	ctx := t.Context()
	service := expenseservice.NewItemizedDraftService(f.repository)
	details := domainexpense.ItemizedDraftInput{
		GroupID: f.groupID, Description: "Lunch", Currency: "USD", TotalMinor: 600, Date: f.now,
		Items: []domainexpense.DraftItem{{Shared: true, ItemInput: domainexpense.ItemInput{Name: "Salad", AmountMinor: 600}}},
	}
	record, err := service.Create(ctx, expenseservice.DraftWriteInput{Actor: f.alex, Details: details})
	require.NoError(t, err)
	require.ElementsMatch(t, []uuid.UUID{f.alex.ID, f.sam.ID}, record.Draft.Items[0].PersonIDs)
	itemID := record.Draft.Items[0].ID
	owner := expenseservice.DraftAccess{ActorID: f.alex.ID, GroupID: f.groupID, DraftID: record.ID}

	// Previously saved drafts left the claims nil for shared lines.
	record.Draft.Items[0].PersonIDs = nil
	legacyState, err := json.Marshal(record.Draft)
	require.NoError(t, err)
	require.NoError(t, f.queries.UpdateItemizedExpenseDraft(ctx, sqlc.UpdateItemizedExpenseDraftParams{
		ID: pgtypeUUID(record.ID), State: legacyState,
	}))
	loaded, err := service.Get(ctx, owner)
	require.NoError(t, err)
	require.ElementsMatch(t, []uuid.UUID{f.alex.ID, f.sam.ID}, loaded.Draft.Items[0].PersonIDs)

	remaining, err := service.SetClaim(ctx, owner, itemID, uuid.Nil, false)
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{f.sam.ID}, remaining.Draft.Items[0].PersonIDs)
	sam := expenseservice.DraftAccess{ActorID: f.sam.ID, GroupID: f.groupID, DraftID: record.ID}
	_, err = service.SetClaim(ctx, sam, itemID, uuid.Nil, false)
	require.NoError(t, err)
	loaded, err = service.Get(ctx, owner)
	require.NoError(t, err)
	require.Empty(t, loaded.Draft.Items[0].PersonIDs)
	require.Zero(t, loaded.Draft.AllocatedItemCount())

	details.Description = "Lunch receipt"
	details.Items[0].ID = itemID
	edited, err := service.Update(ctx, owner, details, loaded.Draft.Revision)
	require.NoError(t, err)
	require.Zero(t, edited.Draft.AllocatedItemCount())
	loaded, err = service.Get(ctx, owner)
	require.NoError(t, err)
	require.Empty(t, loaded.Draft.Items[0].PersonIDs)

	reclaimed, err := service.SetClaim(ctx, sam, itemID, uuid.Nil, true)
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{f.sam.ID}, reclaimed.Draft.Items[0].PersonIDs)
}

func TestItemizedDraftPostsOnceAfterConcurrentFinishes(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	ctx := t.Context()
	service := expenseservice.NewItemizedDraftService(f.repository)
	record, err := service.Create(ctx, expenseservice.DraftWriteInput{Actor: f.alex, ViaAgent: true, Details: domainexpense.ItemizedDraftInput{
		GroupID: f.groupID, Description: "Dinner receipt", Currency: "USD", TotalMinor: 1100, Date: f.now, ExtrasMinor: 100,
		Items: []domainexpense.DraftItem{
			{ItemInput: domainexpense.ItemInput{Name: "Pasta", AmountMinor: 600}},
			{Shared: true, ItemInput: domainexpense.ItemInput{Name: "Salad", AmountMinor: 400}},
		},
	}})
	require.NoError(t, err)
	_, err = service.List(ctx, f.groupID, f.grandma.ID)
	require.ErrorIs(t, err, domainexpense.ErrGroupNotFound)

	access := func(actor domainuser.User) expenseservice.DraftAccess {
		return expenseservice.DraftAccess{ActorID: actor.ID, GroupID: f.groupID, DraftID: record.ID}
	}
	query := domainexpense.ListQuery{ActorUserID: f.alex.ID, GroupID: f.groupID, Limit: 10}
	page, err := f.repository.ListExpenses(ctx, query)
	require.NoError(t, err)
	require.Empty(t, page.Expenses)

	itemID := record.Draft.Items[0].ID
	_, err = service.SetClaim(ctx, access(f.alex), itemID, f.sam.ID, true)
	require.ErrorIs(t, err, domainexpense.ErrDraftCreator)
	for _, actor := range []domainuser.User{f.alex, f.sam} {
		confirmed, err := service.Confirm(ctx, access(actor), uuid.Nil, record.Draft.Revision)
		require.NoError(t, err)
		require.Equal(t, uuid.Nil, confirmed.PostedExpenseID)
	}
	_, err = service.Finish(ctx, access(f.alex), f.alex, record.Draft.Revision, false)
	require.ErrorIs(t, err, domainexpense.ErrDraftUnallocated)

	claimed, err := service.SetClaim(ctx, access(f.alex), itemID, uuid.Nil, true)
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{f.sam.ID}, claimed.Draft.ConfirmedPersonIDs)
	_, err = service.Confirm(ctx, access(f.sam), uuid.Nil, record.Draft.Revision)
	require.ErrorIs(t, err, domainexpense.ErrDraftRevision)
	_, err = service.Finish(ctx, access(f.alex), f.alex, record.Draft.Revision, false)
	require.ErrorIs(t, err, domainexpense.ErrDraftRevision)
	_, err = service.Finish(ctx, access(f.alex), f.alex, claimed.Draft.Revision, false)
	require.ErrorIs(t, err, domainexpense.ErrDraftUnconfirmed)
	ready, err := service.Confirm(ctx, access(f.alex), uuid.Nil, claimed.Draft.Revision)
	require.NoError(t, err)
	require.Equal(t, uuid.Nil, ready.PostedExpenseID)
	_, err = service.Finish(ctx, access(f.sam), f.sam, ready.Draft.Revision, false)
	require.ErrorIs(t, err, domainexpense.ErrDraftCreator)

	var finishes sync.WaitGroup
	postedIDs := make([]uuid.UUID, 2)
	for index := range postedIDs {
		finishes.Go(func() {
			final, err := service.Finish(ctx, access(f.alex), f.alex, ready.Draft.Revision, false)
			if err != nil {
				t.Errorf("finish draft: %v", err)
				return
			}
			postedIDs[index] = final.PostedExpenseID
		})
	}
	finishes.Wait()
	require.NotEqual(t, uuid.Nil, postedIDs[0])
	require.Equal(t, postedIDs[0], postedIDs[1])

	page, err = f.repository.ListExpenses(ctx, query)
	require.NoError(t, err)
	require.Len(t, page.Expenses, 1)
	got := page.Expenses[0]
	require.Equal(t, postedIDs[0], got.ID)
	want := map[uuid.UUID]int64{f.alex.ID: 880, f.sam.ID: 220}
	actual := make(map[uuid.UUID]int64)
	for _, share := range got.Shares {
		actual[share.Person.ID] = share.OwedMinor
	}
	if diff := cmp.Diff(want, actual); diff != "" {
		t.Fatalf("posted shares (-want +got):\n%s", diff)
	}
	open, err := service.List(ctx, f.groupID, f.alex.ID)
	require.NoError(t, err)
	require.Empty(t, open)
}

func TestItemizedDraftKeepsClaimsWhenPlaceholderIsClaimed(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	ctx := t.Context()
	_, err := f.queries.AddGroupMember(ctx, sqlc.AddGroupMemberParams{
		GroupID: pgtypeUUID(f.groupID), UserID: pgtypeUUID(f.grandma.ID), JoinedAt: pgtypeTimestamptz(f.now),
	})
	require.NoError(t, err)
	service := expenseservice.NewItemizedDraftService(f.repository)
	record, err := service.Create(ctx, expenseservice.DraftWriteInput{Actor: f.alex, Details: domainexpense.ItemizedDraftInput{
		GroupID: f.groupID, Description: "Bakery", Currency: "USD", Date: f.now, TotalMinor: 600,
		Items: []domainexpense.DraftItem{{ItemInput: domainexpense.ItemInput{Name: "Bread", AmountMinor: 600}}},
	}})
	require.NoError(t, err)
	owner := expenseservice.DraftAccess{ActorID: f.alex.ID, GroupID: f.groupID, DraftID: record.ID}
	claimed, err := service.SetClaim(ctx, owner, record.Draft.Items[0].ID, f.grandma.ID, true)
	require.NoError(t, err)
	_, err = service.Confirm(ctx, owner, f.grandma.ID, claimed.Draft.Revision)
	require.NoError(t, err)

	member := createUser(t, f.queries, "Grandma", "grandma@example.com", f.now)
	transactor := repositorydb.NewPgxTransactor(f.pool)
	groups := grouprepo.NewGroupRepository(f.queries, transactor, activityrepo.NewActivityRepository(f.queries, transactor))
	_, err = groups.ClaimPlaceholder(ctx, domaingroup.Claim{
		GroupID: f.groupID, ClaimerID: member.ID, PlaceholderID: f.grandma.ID, ActorUserID: member.ID, ClaimedAt: f.now,
	})
	require.NoError(t, err)
	updated, err := service.Get(ctx, expenseservice.DraftAccess{ActorID: member.ID, GroupID: f.groupID, DraftID: record.ID})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{member.ID}, updated.Draft.Items[0].PersonIDs)
	require.Contains(t, updated.Draft.ParticipantIDs, member.ID)
	require.NotContains(t, updated.Draft.ParticipantIDs, f.grandma.ID)
	require.Empty(t, updated.Draft.ConfirmedPersonIDs)
	require.Greater(t, updated.Draft.Revision, claimed.Draft.Revision)
}
