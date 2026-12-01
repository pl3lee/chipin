package ratelimit

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

// FailureCounter counts failed attempts in a fixed window and lets a route ask
// before it does any work whether the window is spent. The route records only
// failures, so a correct attempt never counts against the caller.
type FailureCounter struct {
	client redis.Cmdable
}

func NewFailureCounter(client redis.Cmdable) *FailureCounter {
	return &FailureCounter{client: client}
}

// Blocked reports whether the window already holds limit failures. A missing
// counter is unblocked.
func (c *FailureCounter) Blocked(ctx context.Context, key string, limit int64) (bool, error) {
	count, err := c.client.Get(ctx, key).Int64()
	if errors.Is(err, redis.Nil) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("read failed attempt counter: %w", err)
	}

	return count >= limit, nil
}

// Record counts one failure. The first failure in a window starts it; the
// window then runs from that failure to its end.
func (c *FailureCounter) Record(ctx context.Context, key string, window time.Duration) error {
	count, err := c.client.Incr(ctx, key).Result()
	if err != nil {
		return fmt.Errorf("increment failed attempt counter: %w", err)
	}

	if count == 1 {
		if err := c.client.Expire(ctx, key, window).Err(); err != nil {
			return fmt.Errorf("set failed attempt window: %w", err)
		}
	}

	return nil
}
