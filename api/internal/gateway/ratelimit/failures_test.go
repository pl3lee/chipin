package ratelimit

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	miniredis "github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
)

func TestFailureCounterReservesOnlyTheAttemptsInTheWindow(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	miniRedis := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	counter := NewFailureCounter(client)

	for attempt := 1; attempt <= 2; attempt++ {
		allowed, err := counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
		require.NoError(t, err)
		require.True(t, allowed)
	}

	allowed, err := counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
	require.NoError(t, err)
	require.False(t, allowed)
	require.Positive(t, miniRedis.TTL("sign_in:failures"))

	miniRedis.FastForward(15*time.Minute + time.Second)

	allowed, err = counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
	require.NoError(t, err)
	require.True(t, allowed)
}

func TestFailureCounterGivesASuccessfulAttemptBack(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	miniRedis := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	counter := NewFailureCounter(client)

	for attempt := 1; attempt <= 2; attempt++ {
		allowed, err := counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
		require.NoError(t, err)
		require.True(t, allowed)
	}

	require.NoError(t, counter.Release(ctx, "sign_in:failures"))

	allowed, err := counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
	require.NoError(t, err)
	require.True(t, allowed)
}

func TestFailureCounterReleasesTheLastSlotWithoutLeavingTheKey(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	miniRedis := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	counter := NewFailureCounter(client)

	allowed, err := counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
	require.NoError(t, err)
	require.True(t, allowed)

	require.NoError(t, counter.Release(ctx, "sign_in:failures"))
	require.False(t, miniRedis.Exists("sign_in:failures"))

	allowed, err = counter.Reserve(ctx, "sign_in:failures", 2, 15*time.Minute)
	require.NoError(t, err)
	require.True(t, allowed)
	require.Positive(t, miniRedis.TTL("sign_in:failures"))
}

func TestFailureCounterLetsAtMostTheLimitOfAParallelBurstThrough(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	miniRedis := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = client.Close() })
	counter := NewFailureCounter(client)

	const attempts = 50
	allowed := make([]bool, attempts)
	errs := make([]error, attempts)
	var wait sync.WaitGroup
	for i := range attempts {
		wait.Add(1)
		go func() {
			defer wait.Done()
			allowed[i], errs[i] = counter.Reserve(ctx, "sign_in:failures", 10, 15*time.Minute)
		}()
	}
	wait.Wait()

	passed := 0
	for i := range attempts {
		require.NoError(t, errs[i], fmt.Sprintf("attempt %d", i))
		if allowed[i] {
			passed++
		}
	}
	require.Equal(t, 10, passed)
	require.Positive(t, miniRedis.TTL("sign_in:failures"))
}
