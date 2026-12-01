package ratelimit

import (
	"context"
	"testing"
	"time"

	miniredis "github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
)

func TestFailureCounterBlocksWhenTheWindowIsSpent(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	miniRedis := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	counter := NewFailureCounter(client)

	blocked, err := counter.Blocked(ctx, "sign_in:failures", 2)
	require.NoError(t, err)
	require.False(t, blocked)

	require.NoError(t, counter.Record(ctx, "sign_in:failures", 15*time.Minute))
	blocked, err = counter.Blocked(ctx, "sign_in:failures", 2)
	require.NoError(t, err)
	require.False(t, blocked)

	require.NoError(t, counter.Record(ctx, "sign_in:failures", 15*time.Minute))
	blocked, err = counter.Blocked(ctx, "sign_in:failures", 2)
	require.NoError(t, err)
	require.True(t, blocked)

	miniRedis.FastForward(15*time.Minute + time.Second)

	blocked, err = counter.Blocked(ctx, "sign_in:failures", 2)
	require.NoError(t, err)
	require.False(t, blocked)
}
