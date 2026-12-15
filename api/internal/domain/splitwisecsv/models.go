package splitwisecsv

import "time"

type File struct {
	People []string
	Rows   []Row
}

// Row is one expense or payment line of an export. Cost and Nets hold the decimal strings
// exactly as they appear in the file, because converting them needs the currency exponent.
// Nets has one entry per person, in the same order as File.People.
type Row struct {
	Line        int
	Date        time.Time
	Description string
	Category    string
	Cost        string
	Currency    string
	Nets        []string
	IsPayment   bool
}
