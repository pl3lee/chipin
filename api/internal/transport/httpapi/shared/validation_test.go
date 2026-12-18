package shared_test

import (
	"testing"

	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

func TestValidateStruct(t *testing.T) {
	t.Parallel()

	type payload struct {
		Name      string   `json:"name" apicheck:"notblank"`
		Date      string   `json:"date" apicheck:"required,date"`
		Currency  string   `json:"currency" apicheck:"notblank,currency"`
		ID        string   `json:"id" apicheck:"required,uuid_not_nil"`
		Limit     string   `json:"limit" apicheck:"list_limit"`
		PersonIDs []string `json:"person_ids" apicheck:"dive,required,uuid_not_nil"`
	}

	valid := payload{
		Name:      " Groceries ",
		Date:      "2026-03-28",
		Currency:  " USD ",
		ID:        "0195df03-b401-7000-8000-000000004003",
		Limit:     "100",
		PersonIDs: []string{"0195df03-b401-7000-8000-000000004004"},
	}
	require.NoError(t, sharedapi.ValidateStruct(valid))

	tests := []struct {
		name  string
		input payload
	}{
		{name: "blank string", input: payload{Date: valid.Date, Currency: valid.Currency, ID: valid.ID, Limit: valid.Limit, PersonIDs: valid.PersonIDs}},
		{name: "bad date", input: payload{Name: valid.Name, Date: "2026-3-28", Currency: valid.Currency, ID: valid.ID, Limit: valid.Limit, PersonIDs: valid.PersonIDs}},
		{name: "bad currency", input: payload{Name: valid.Name, Date: valid.Date, Currency: "dollars", ID: valid.ID, Limit: valid.Limit, PersonIDs: valid.PersonIDs}},
		{name: "zero uuid", input: payload{Name: valid.Name, Date: valid.Date, Currency: valid.Currency, ID: "00000000-0000-0000-0000-000000000000", Limit: valid.Limit, PersonIDs: valid.PersonIDs}},
		{name: "limit too high", input: payload{Name: valid.Name, Date: valid.Date, Currency: valid.Currency, ID: valid.ID, Limit: "101", PersonIDs: valid.PersonIDs}},
		{name: "invalid array item", input: payload{Name: valid.Name, Date: valid.Date, Currency: valid.Currency, ID: valid.ID, Limit: valid.Limit, PersonIDs: []string{"not-a-uuid"}}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			require.Error(t, sharedapi.ValidateStruct(tt.input))
		})
	}
}

func TestValidateVar(t *testing.T) {
	t.Parallel()

	require.NoError(t, sharedapi.ValidateVar("currency", "USD", "currency"))
	require.NoError(t, sharedapi.ValidateVar("currency", "usd", "currency"))
	require.Error(t, sharedapi.ValidateVar("currency", " dollars ", "currency"))
}
