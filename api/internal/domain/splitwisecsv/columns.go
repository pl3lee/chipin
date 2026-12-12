package splitwisecsv

import (
	"fmt"
	"strings"
)

// PersonColumnKey is the identity of a person column: the name trimmed, with
// CRLF/CR line endings normalized to LF as the csv reader does.
func PersonColumnKey(name string) string {
	normalized := strings.ReplaceAll(name, "\r\n", "\n")
	normalized = strings.ReplaceAll(normalized, "\r", "\n")

	return strings.TrimSpace(normalized)
}

// validatePersonColumns rejects empty person column names and names that
// collide under PersonColumnKey.
func validatePersonColumns(people []string) error {
	seen := make(map[string]struct{}, len(people))
	for i, field := range people {
		key := PersonColumnKey(field)
		if key == "" {
			return fmt.Errorf("person column %d is empty: %w", i+1, ErrInvalidHeader)
		}
		if _, ok := seen[key]; ok {
			return fmt.Errorf("person column %q appears twice: %w", key, ErrInvalidHeader)
		}
		seen[key] = struct{}{}
	}

	return nil
}
