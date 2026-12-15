package splitwisecsv

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
)

func TestWrite(t *testing.T) {
	t.Parallel()

	people := []string{"Alice Smith", "Bob", "Carol"}
	rows := []Row{
		{
			Date:        date(2026, time.January, 3),
			Description: "Groceries",
			Category:    "Groceries",
			Cost:        "60.00",
			Currency:    "USD",
			Nets:        []string{"40.00", "-20.00", "-20.00"},
		},
		{
			Date:        date(2026, time.January, 5),
			Description: "Dinner, with \"Bob\"",
			Category:    "Dining out",
			Cost:        "20.00",
			Currency:    "USD",
			Nets:        []string{"10.00", "-10.00", "0.00"},
		},
	}

	var out strings.Builder
	if err := Write(&out, people, rows); err != nil {
		t.Fatalf("Write() error = %v", err)
	}

	want := "Date,Description,Category,Cost,Currency,Alice Smith,Bob,Carol\n" +
		"2026-01-03,Groceries,Groceries,60.00,USD,40.00,-20.00,-20.00\n" +
		"2026-01-05,\"Dinner, with \"\"Bob\"\"\",Dining out,20.00,USD,10.00,-10.00,0.00\n"
	if diff := cmp.Diff(want, out.String()); diff != "" {
		t.Errorf("Write() mismatch (-want +got):\n%s", diff)
	}
}

func TestWriteParseRoundTrip(t *testing.T) {
	t.Parallel()

	people := []string{"Alice Smith", "Bob", "Carol"}
	rows := []Row{
		{
			Line:        2,
			Date:        date(2026, time.January, 3),
			Description: "Groceries",
			Category:    "Groceries",
			Cost:        "60.00",
			Currency:    "USD",
			Nets:        []string{"40.00", "-20.00", "-20.00"},
		},
		{
			Line:        3,
			Date:        date(2026, time.January, 5),
			Description: "Alice S. paid Bob",
			Category:    "Payment",
			Cost:        "20.00",
			Currency:    "USD",
			Nets:        []string{"20.00", "-20.00", "0.00"},
			IsPayment:   true,
		},
		{
			Line:        4,
			Date:        date(2026, time.February, 1),
			Description: "Dinner, with \"Bob\"",
			Category:    "",
			Cost:        "42.10",
			Currency:    "EUR",
			Nets:        []string{"21.05", "-21.05", "0.00"},
		},
	}

	var out strings.Builder
	if err := Write(&out, people, rows); err != nil {
		t.Fatalf("Write() error = %v", err)
	}

	got, err := Parse(strings.NewReader(out.String()))
	if err != nil {
		t.Fatalf("Parse() error = %v", err)
	}
	if diff := cmp.Diff(File{People: people, Rows: rows}, got); diff != "" {
		t.Errorf("round trip mismatch (-want +got):\n%s", diff)
	}
}

func TestWriteReportsWriterError(t *testing.T) {
	t.Parallel()

	err := Write(failingWriter{}, []string{"Alice", "Bob"}, nil)
	if err == nil {
		t.Fatal("Write() error = nil, want the writer failure")
	}
	if !strings.Contains(err.Error(), "disk full") {
		t.Errorf("Write() error = %q, want it to name the writer failure", err)
	}
}

func TestWriteReportsWriterErrorOnLongRow(t *testing.T) {
	t.Parallel()

	rows := []Row{{
		Date:        date(2026, time.January, 3),
		Description: strings.Repeat("long description ", 400),
		Cost:        "60.00",
		Currency:    "USD",
		Nets:        []string{"60.00", "0.00"},
	}}

	err := Write(failingWriter{}, []string{"Alice", "Bob"}, rows)
	if err == nil {
		t.Fatal("Write() error = nil, want the writer failure")
	}
	if !strings.Contains(err.Error(), "write row 1: disk full") {
		t.Errorf("Write() error = %q, want it to name the failing row write", err)
	}
}

func TestWriteReportsWriterErrorOnLongHeader(t *testing.T) {
	t.Parallel()

	people := make([]string, 0, 200)
	for i := 0; i < 200; i++ {
		people = append(people, fmt.Sprintf("Person With Long Name %d", i))
	}

	err := Write(failingWriter{}, people, nil)
	if err == nil {
		t.Fatal("Write() error = nil, want the writer failure")
	}
	if !strings.Contains(err.Error(), "write header: disk full") {
		t.Errorf("Write() error = %q, want it to name the failing header write", err)
	}
}

type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) {
	return 0, errors.New("disk full")
}

func TestWriteErrors(t *testing.T) {
	t.Parallel()

	people := []string{"Alice", "Bob"}
	okRow := Row{
		Date:        date(2026, time.January, 3),
		Description: "Groceries",
		Category:    "Groceries",
		Cost:        "60.00",
		Currency:    "USD",
		Nets:        []string{"40.00", "-20.00"},
	}

	cases := []struct {
		name    string
		people  []string
		rows    []Row
		wantErr error
		wantMsg string
	}{
		{
			name:    "no people",
			people:  nil,
			wantErr: ErrInvalidHeader,
			wantMsg: "at least one person column",
		},
		{
			name:    "empty person name",
			people:  []string{"Alice", " "},
			wantErr: ErrInvalidHeader,
			wantMsg: "person column 2 is empty",
		},
		{
			name:    "row with wrong number of nets",
			people:  people,
			rows:    []Row{{Date: okRow.Date, Description: okRow.Description, Cost: "60.00", Currency: "USD", Nets: []string{"60.00"}}},
			wantErr: ErrInvalidRow,
			wantMsg: "row 1: 1 nets for 2 person columns",
		},
		{
			name:    "row without description",
			people:  people,
			rows:    []Row{{Date: okRow.Date, Description: " ", Cost: "60.00", Currency: "USD", Nets: okRow.Nets}},
			wantErr: ErrInvalidRow,
			wantMsg: "row 1: description is empty",
		},
		{
			name:    "row with bad cost",
			people:  people,
			rows:    []Row{{Date: okRow.Date, Description: "Groceries", Cost: "sixty", Currency: "USD", Nets: okRow.Nets}},
			wantErr: ErrInvalidRow,
			wantMsg: "row 1: cost \"sixty\" is not a decimal number",
		},
		{
			name:    "row with bad net",
			people:  people,
			rows:    []Row{{Date: okRow.Date, Description: "Groceries", Cost: "60.00", Currency: "USD", Nets: []string{"40.00", "n/a"}}},
			wantErr: ErrInvalidRow,
			wantMsg: "row 1: net \"n/a\" is not a decimal number",
		},
		{
			name:    "row without currency",
			people:  people,
			rows:    []Row{{Date: okRow.Date, Description: "Groceries", Cost: "60.00", Currency: "", Nets: okRow.Nets}},
			wantErr: ErrInvalidRow,
			wantMsg: "row 1: currency is empty",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			var out strings.Builder
			err := Write(&out, tc.people, tc.rows)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("Write() error = %v, want %v", err, tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantMsg) {
				t.Errorf("Write() error = %q, want it to contain %q", err, tc.wantMsg)
			}
			if out.Len() > 0 {
				t.Errorf("Write() wrote %q before failing", out.String())
			}
		})
	}
}
