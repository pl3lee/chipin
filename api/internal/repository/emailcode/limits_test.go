package emailcode

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/pl3lee/chipin/api/internal/domain/signincode"
	"github.com/redis/go-redis/v9"
)

func TestLimitsPerAddressAndGlobal(t *testing.T) {
	server := miniredis.RunT(t)
	limits := NewSendLimitRepository(redis.NewClient(&redis.Options{Addr: server.Addr()}))
	current := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	limits.now = func() time.Time { return current }
	ctx := context.Background()
	if got, err := limits.Allow(ctx, "a@example.com"); err != nil || got != signincode.LimitAllowed {
		t.Fatalf("first = %v, %v", got, err)
	}
	if got, err := limits.Allow(ctx, "a@example.com"); err != nil || got != signincode.LimitRefused {
		t.Fatalf("second = %v, %v", got, err)
	}
	current = current.Add(61 * time.Second)
	for i := 0; i < 4; i++ {
		if got, err := limits.Allow(ctx, "a@example.com"); err != nil || got != signincode.LimitAllowed {
			t.Fatalf("hour attempt %d = %v, %v", i+2, got, err)
		}
		current = current.Add(61 * time.Second)
	}
	if got, err := limits.Allow(ctx, "a@example.com"); err != nil || got != signincode.LimitRefused {
		t.Fatalf("sixth hourly attempt = %v, %v", got, err)
	}
	server.FlushAll()
	for i := 0; i < 200; i++ {
		got, err := limits.Allow(ctx, fmt.Sprintf("person-%d@example.com", i))
		if err != nil || got != signincode.LimitAllowed {
			t.Fatalf("global attempt %d = %v, %v", i, got, err)
		}
	}
	if got, err := limits.Allow(ctx, "last@example.com"); err != nil || got != signincode.LimitRefused {
		t.Fatalf("global limit = %v, %v", got, err)
	}
}
