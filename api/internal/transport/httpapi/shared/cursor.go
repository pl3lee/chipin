package shared

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
)

func EncodeCursor[T any](payload T) (string, error) {
	data, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("marshal cursor: %w", err)
	}

	return base64.RawURLEncoding.EncodeToString(data), nil
}

func DecodeCursor[T any](raw string) (T, error) {
	var payload T

	data, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return payload, fmt.Errorf("decode cursor: %w", err)
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return payload, fmt.Errorf("unmarshal cursor: %w", err)
	}

	return payload, nil
}
