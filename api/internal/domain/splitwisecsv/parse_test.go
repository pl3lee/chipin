package splitwisecsv

import (
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
)

const sampleExport = "Date,Description,Category,Cost,Currency,Alice Smith,Bob,Carol\n" +
	"2026-01-03,Groceries,Groceries,60.00,USD,40.00,-20.00,-20.00\n" +
	"2026-01-05,Alice S. paid Bob,Payment,20.00,USD,20.00,-20.00,0.00\n" +
	"\n" +
	"2026-01-31,Total balance, , ,USD,40.00,-40.00,0.00\n"

func date(year int, month time.Month, day int) time.Time {
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

func TestParse(t *testing.T) {
	t.Parallel()

	want := File{
		People: []string{"Alice Smith", "Bob", "Carol"},
		Rows: []Row{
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
		},
	}

	got, err := Parse(strings.NewReader(sampleExport))
	if err != nil {
		t.Fatalf("Parse() error = %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Parse() mismatch (-want +got):\n%s", diff)
	}
}

func TestParseTolerantInput(t *testing.T) {
	t.Parallel()

	input := "\ufeff" +
		"Date, Description ,Category,Cost,Currency,Alice Smith,Bob\r\n" +
		"\r\n" +
		"2026-01-05,Alice S. paid Bob,Payment,20.00,USD,20.00,-20.00\r\n" +
		"   \r\n" +
		"2026-02-01,\"Dinner, with Bob\",Dining out,42.10,USD, +21.05 ,-21.05\r\n" +
		",Total balance, , ,USD,41.05,-41.05\r\n"

	want := File{
		People: []string{"Alice Smith", "Bob"},
		Rows: []Row{
			{
				Line:        3,
				Date:        date(2026, time.January, 5),
				Description: "Alice S. paid Bob",
				Category:    "Payment",
				Cost:        "20.00",
				Currency:    "USD",
				Nets:        []string{"20.00", "-20.00"},
				IsPayment:   true,
			},
			{
				Line:        5,
				Date:        date(2026, time.February, 1),
				Description: "Dinner, with Bob",
				Category:    "Dining out",
				Cost:        "42.10",
				Currency:    "USD",
				Nets:        []string{"+21.05", "-21.05"},
			},
		},
	}

	got, err := Parse(strings.NewReader(input))
	if err != nil {
		t.Fatalf("Parse() error = %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Parse() mismatch (-want +got):\n%s", diff)
	}
}

func TestParseWithoutRows(t *testing.T) {
	t.Parallel()

	got, err := Parse(strings.NewReader("Date,Description,Category,Cost,Currency,Bob\n\n,Total balance, , ,USD,0.00\n"))
	if err != nil {
		t.Fatalf("Parse() error = %v", err)
	}
	if diff := cmp.Diff(File{People: []string{"Bob"}, Rows: []Row{}}, got); diff != "" {
		t.Errorf("Parse() mismatch (-want +got):\n%s", diff)
	}
}

func TestParseReaderError(t *testing.T) {
	t.Parallel()

	const header = "Date,Description,Category,Cost,Currency,Alice,Bob\n"
	reader := io.MultiReader(
		strings.NewReader(header+"2026-01-03,Groceries,Groceries,60.00,USD,40.00,-20.00\n"),
		failingReader{},
	)

	_, err := Parse(reader)
	if err == nil {
		t.Fatal("Parse() error = nil, want the reader failure")
	}
	if errors.Is(err, ErrInvalidRow) {
		t.Errorf("Parse() error = %v, want the reader failure rather than a format error", err)
	}
	if !strings.Contains(err.Error(), "read export: broken pipe") {
		t.Errorf("Parse() error = %q, want it to name the reader failure", err)
	}
}

type failingReader struct{}

func (failingReader) Read([]byte) (int, error) {
	return 0, errors.New("broken pipe")
}

func TestParseErrors(t *testing.T) {
	t.Parallel()

	const header = "Date,Description,Category,Cost,Currency,Alice,Bob\n"

	cases := []struct {
		name    string
		input   string
		wantErr error
		wantMsg string
	}{
		{
			name:    "empty file",
			input:   "",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 1:",
		},
		{
			name:    "no header",
			input:   "\n\n",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 1:",
		},
		{
			name:    "header columns renamed",
			input:   "date,Description,Category,Cost,Currency,Alice\n",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 1: column 1 is \"date\"",
		},
		{
			name:    "header without person column",
			input:   "Date,Description,Category,Cost,Currency\n",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 1:",
		},
		{
			name:    "header with empty person column",
			input:   "Date,Description,Category,Cost,Currency,Alice,,Bob\n",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 1: person column 2 is empty",
		},
		{
			name:    "header with repeated person column",
			input:   "Date,Description,Category,Cost,Currency,Alice,Alice\n",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 1: person column \"Alice\" appears twice",
		},
		{
			name:    "row with too few columns",
			input:   header + "2026-01-03,Groceries,Groceries,60.00,USD,40.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: 6 columns, want 7",
		},
		{
			name:    "bad date",
			input:   header + "03/01/2026,Groceries,Groceries,60.00,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: date \"03/01/2026\" is not YYYY-MM-DD",
		},
		{
			name:    "empty description",
			input:   header + "2026-01-03, ,Groceries,60.00,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: description is empty",
		},
		{
			name:    "bad cost",
			input:   header + "2026-01-03,Groceries,Groceries,sixty,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: cost \"sixty\" is not a decimal number",
		},
		{
			name:    "empty currency",
			input:   header + "2026-01-03,Groceries,Groceries,60.00, ,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: currency is empty",
		},
		{
			name:    "empty cost",
			input:   header + "2026-01-03,Groceries,Groceries, ,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: cost \" \" is not a decimal number",
		},
		{
			name:    "cost with two decimal points",
			input:   header + "2026-01-03,Groceries,Groceries,1.2.3,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: cost \"1.2.3\" is not a decimal number",
		},
		{
			name:    "cost with only a sign",
			input:   header + "2026-01-03,Groceries,Groceries,-,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: cost \"-\" is not a decimal number",
		},
		{
			name:    "bad net",
			input:   header + "2026-01-03,Groceries,Groceries,60.00,USD,n/a,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: net for person column 1 is \"n/a\"",
		},
		{
			name:    "header after blank lines",
			input:   "\n\nDate,Wrong,Category,Cost,Currency,Alice\n",
			wantErr: ErrInvalidHeader,
			wantMsg: "Row 3: column 2 is \"Wrong\"",
		},
		{
			name:    "malformed quoting",
			input:   header + "2026-01-03,\"Groceries,Groceries,60.00,USD,40.00,-20.00\n",
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: extraneous or missing \" in quoted-field",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			_, err := Parse(strings.NewReader(tc.input))
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("Parse() error = %v, want %v", err, tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantMsg) {
				t.Errorf("Parse() error = %q, want it to contain %q", err, tc.wantMsg)
			}
		})
	}
}
