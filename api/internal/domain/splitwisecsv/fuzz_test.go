package splitwisecsv

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

func FuzzParse(f *testing.F) {
	const header = "Date,Description,Category,Cost,Currency,Alex,Sam\n"
	f.Add([]byte(header + "2026-11-19,Dinner,Dining out,30.00,USD,15.00,-15.00\n"))
	f.Add([]byte("\xef\xbb\xbf" + header + "\n2026-11-19,Sam paid Alex,Payment,15.00,USD,-15.00,15.00\n,Total balance,,,USD,0.00,0.00\n"))
	f.Add([]byte(header + "2026-11-19,\"Tea, \"\"green\"\"\nand cake\",General,+.5,JPY,-0.25,0.25\n"))
	f.Add([]byte(header + "2026-11-19,Dinner,Dining out,1e3,USD,0,0\n"))
	f.Add([]byte("Date,Description\n"))

	f.Fuzz(func(t *testing.T, export []byte) {
		parsed, err := Parse(bytes.NewReader(export))
		if err != nil {
			if !errors.Is(err, ErrInvalidHeader) && !errors.Is(err, ErrInvalidRow) {
				t.Fatalf("Parse() error = %v, want an export error", err)
			}
			return
		}
		var written strings.Builder
		if err := Write(&written, parsed.People, parsed.Rows); err != nil {
			t.Fatalf("Write() rejects a parsed export: %v", err)
		}
		if strings.Contains(written.String(), "\r\n") {
			t.Skip("encoding/csv reads a carriage return before a newline as a newline")
		}
		reparsed, err := Parse(strings.NewReader(written.String()))
		if err != nil {
			t.Fatalf("Parse() rejects a written export: %v\n%s", err, written.String())
		}
		if diff := cmp.Diff(parsed, reparsed, cmpopts.IgnoreFields(Row{}, "Line")); diff != "" {
			t.Fatalf("round trip mismatch (-parsed +reparsed):\n%s", diff)
		}
	})
}
