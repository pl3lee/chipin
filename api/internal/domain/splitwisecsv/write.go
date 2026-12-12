package splitwisecsv

import (
	"encoding/csv"
	"fmt"
	"io"
	"strings"
)

// Write renders rows as a Splitwise CSV export, so other apps can import them. It writes no
// total line; quoting is left to encoding/csv.
func Write(w io.Writer, people []string, rows []Row) error {
	if len(people) == 0 {
		return fmt.Errorf("at least one person column is required: %w", ErrInvalidHeader)
	}
	if err := validatePersonColumns(people); err != nil {
		return err
	}

	writer := csv.NewWriter(w)
	record := make([]string, 0, len(headerColumns)+len(people))
	record = append(record, headerColumns...)
	record = append(record, people...)
	if err := writer.Write(record); err != nil {
		return fmt.Errorf("write header: %w", err)
	}

	for i, row := range rows {
		if err := row.valid(len(people)); err != nil {
			return fmt.Errorf("row %d: %w", i+1, err)
		}
		record = record[:0]
		record = append(record, row.Date.Format(dateLayout), row.Description, row.Category, row.Cost, row.Currency)
		record = append(record, row.Nets...)
		if err := writer.Write(record); err != nil {
			return fmt.Errorf("write row %d: %w", i+1, err)
		}
	}
	writer.Flush()
	return writer.Error()
}

func validatePersonColumns(people []string) error {
	seen := make(map[string]struct{}, len(people))
	for i, field := range people {
		name := strings.TrimSpace(field)
		if name == "" {
			return fmt.Errorf("person column %d is empty: %w", i+1, ErrInvalidHeader)
		}
		if _, ok := seen[name]; ok {
			return fmt.Errorf("person column %q appears twice: %w", name, ErrInvalidHeader)
		}
		seen[name] = struct{}{}
	}

	return nil
}

func (r Row) valid(peopleCount int) error {
	if len(r.Nets) != peopleCount {
		return fmt.Errorf("%d nets for %d person columns: %w", len(r.Nets), peopleCount, ErrInvalidRow)
	}
	if strings.TrimSpace(r.Description) == "" {
		return fmt.Errorf("description is empty: %w", ErrInvalidRow)
	}
	if !isDecimal(r.Cost) {
		return fmt.Errorf("cost %q is not a decimal number: %w", r.Cost, ErrInvalidRow)
	}
	if strings.TrimSpace(r.Currency) == "" {
		return fmt.Errorf("currency is empty: %w", ErrInvalidRow)
	}
	for _, net := range r.Nets {
		if !isDecimal(net) {
			return fmt.Errorf("net %q is not a decimal number: %w", net, ErrInvalidRow)
		}
	}
	return nil
}
