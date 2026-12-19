package splitwisecsv

import (
	"bufio"
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
)

const (
	dateLayout = "2006-01-02"
	// totalBalanceDescription is the trailing summary line Splitwise appends; it carries a
	// date in some exports and an empty first column in others, so only its description
	// identifies it.
	totalBalanceDescription = "Total balance"
	paymentCategory         = "Payment"
)

var headerColumns = []string{"Date", "Description", "Category", "Cost", "Currency"}

var utf8BOM = []byte{0xef, 0xbb, 0xbf}

// Parse reads a Splitwise CSV export. Blank lines and the trailing "Total balance" line are
// skipped. A malformed export fails with ErrInvalidHeader or ErrInvalidRow wrapped with the
// line it was found on.
func Parse(r io.Reader) (File, error) {
	reader := csv.NewReader(stripBOM(r))
	reader.FieldsPerRecord = -1

	record, err := reader.Read()
	if err != nil {
		var parseErr *csv.ParseError
		if errors.As(err, &parseErr) {
			return File{}, fmt.Errorf("Row %d: %w: %w", parseErr.StartLine, ErrInvalidHeader, parseErr.Err)
		}
		return File{}, fmt.Errorf("Row 1: missing header: %w", ErrInvalidHeader)
	}
	headerLine, _ := reader.FieldPos(0)
	people, err := parseHeader(record, headerLine)
	if err != nil {
		return File{}, err
	}

	file := File{People: people, Rows: []Row{}}
	for {
		record, err = reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			var parseErr *csv.ParseError
			if !errors.As(err, &parseErr) {
				return File{}, fmt.Errorf("read export: %w", err)
			}
			return File{}, fmt.Errorf("Row %d: %w: %w", parseErr.StartLine, ErrInvalidRow, parseErr.Err)
		}
		if isBlankRecord(record) {
			continue
		}
		line, _ := reader.FieldPos(0)
		row, err := parseRow(record, len(people), line)
		if err != nil {
			return File{}, err
		}
		if row == nil {
			continue
		}
		file.Rows = append(file.Rows, *row)
	}
	return file, nil
}

func parseHeader(record []string, line int) ([]string, error) {
	want := len(headerColumns) + 1
	if len(record) < want {
		return nil, fmt.Errorf("Row %d: header is %q, want %s and at least one person column: %w",
			line, record, strings.Join(headerColumns, ","), ErrInvalidHeader)
	}
	for i, column := range headerColumns {
		got := strings.TrimSpace(record[i])
		if got != column {
			return nil, fmt.Errorf("Row %d: column %d is %q, want %q: %w", line, i+1, got, column, ErrInvalidHeader)
		}
	}
	people := make([]string, 0, len(record)-len(headerColumns))
	for _, field := range record[len(headerColumns):] {
		people = append(people, strings.TrimSpace(field))
	}
	if err := validatePersonColumns(people); err != nil {
		return nil, fmt.Errorf("Row %d: %w", line, err)
	}
	return people, nil
}

func parseRow(record []string, peopleCount, line int) (*Row, error) {
	if len(record) > 1 && strings.EqualFold(strings.TrimSpace(record[1]), totalBalanceDescription) {
		return nil, nil
	}
	if want := len(headerColumns) + peopleCount; len(record) != want {
		return nil, fmt.Errorf("Row %d: %d columns, want %d: %w", line, len(record), want, ErrInvalidRow)
	}

	date, err := time.Parse(dateLayout, strings.TrimSpace(record[0]))
	if err != nil {
		return nil, fmt.Errorf("Row %d: date %q is not YYYY-MM-DD: %w", line, record[0], ErrInvalidRow)
	}
	description := strings.TrimSpace(record[1])
	if description == "" {
		return nil, fmt.Errorf("Row %d: description is empty: %w", line, ErrInvalidRow)
	}
	category := strings.TrimSpace(record[2])
	cost := strings.TrimSpace(record[3])
	if !isDecimal(cost) {
		return nil, fmt.Errorf("Row %d: cost %q is not a decimal number: %w", line, record[3], ErrInvalidRow)
	}
	currency := strings.TrimSpace(record[4])
	if currency == "" {
		return nil, fmt.Errorf("Row %d: currency is empty: %w", line, ErrInvalidRow)
	}
	nets := make([]string, 0, peopleCount)
	for i, field := range record[len(headerColumns):] {
		net := strings.TrimSpace(field)
		if !isDecimal(net) {
			return nil, fmt.Errorf("Row %d: net for person column %d is %q, not a decimal number: %w",
				line, i+1, field, ErrInvalidRow)
		}
		nets = append(nets, net)
	}

	return &Row{
		Line:        line,
		Date:        date,
		Description: description,
		Category:    category,
		Cost:        cost,
		Currency:    currency,
		Nets:        nets,
		IsPayment:   strings.EqualFold(category, paymentCategory),
	}, nil
}

func isBlankRecord(record []string) bool {
	for _, field := range record {
		if strings.TrimSpace(field) != "" {
			return false
		}
	}
	return true
}

func isDecimal(s string) bool {
	if s == "" {
		return false
	}
	if s[0] == '+' || s[0] == '-' {
		s = s[1:]
	}
	digits, dot := 0, false
	for i := 0; i < len(s); i++ {
		switch c := s[i]; {
		case c >= '0' && c <= '9':
			digits++
		case c == '.' && !dot:
			dot = true
		default:
			return false
		}
	}
	return digits > 0
}

func stripBOM(r io.Reader) io.Reader {
	reader := bufio.NewReader(r)
	if prefix, err := reader.Peek(3); err == nil && bytes.Equal(prefix, utf8BOM) {
		_, _ = reader.Discard(3)
	}
	return reader
}
