package ratelimit

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

// FailureCounter reserves failed attempts in a fixed window.
type FailureCounter struct {
	client redis.Cmdable
}

func NewFailureCounter(client redis.Cmdable) *FailureCounter {
	return &FailureCounter{client: client}
}

// Reserve takes one slot of the window and reports whether it was free.
func (c *FailureCounter) Reserve(ctx context.Context, key string, limit int64, window time.Duration) (bool, error) {
	pipe := c.client.TxPipeline()
	pipe.SetNX(ctx, key, 0, window)
	count := pipe.Incr(ctx, key)
	if _, err := pipe.Exec(ctx); err != nil {
		return false, fmt.Errorf("reserve failed attempt: %w", err)
	}

	if count.Val() <= 1 {
		if err := c.client.Expire(ctx, key, window).Err(); err != nil {
			return false, fmt.Errorf("start failed attempt window: %w", err)
		}
	}

	return count.Val() <= limit, nil
}

// Release gives a slot back.
func (c *FailureCounter) Release(ctx context.Context, key string) error {
	count, err := c.client.Decr(ctx, key).Result()
	if err != nil && !errors.Is(err, redis.Nil) {
		return fmt.Errorf("release failed attempt: %w", err)
	}
	if count <= 0 {
		if err := c.client.Del(ctx, key).Err(); err != nil {
			return fmt.Errorf("clear failed attempt window: %w", err)
		}
	}

	return nil
}
