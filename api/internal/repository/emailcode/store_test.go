package emailcode

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/pl3lee/chipin/api/internal/domain/signincode"
	"github.com/redis/go-redis/v9"
)

func testStore(t *testing.T) (*SignInCodeRepositoryImpl, *miniredis.Miniredis) {
	t.Helper()
	server := miniredis.RunT(t)
	return NewSignInCodeRepository(redis.NewClient(&redis.Options{Addr: server.Addr()})), server
}

func TestIssueReplacesCodeAndExpires(t *testing.T) {
	store, server := testStore(t)
	ctx := context.Background()
	if err := store.Issue(ctx, "a@example.com", "111111"); err != nil {
		t.Fatal(err)
	}
	server.FastForward(9 * time.Minute)
	if err := store.Issue(ctx, "a@example.com", "222222"); err != nil {
		t.Fatal(err)
	}
	if got, err := store.Verify(ctx, "a@example.com", "111111"); err != nil || got != signincode.VerifyWrong {
		t.Fatalf("old code = %v, %v", got, err)
	}
	if got, err := store.Verify(ctx, "a@example.com", "222222"); err != nil || got != signincode.VerifyCorrect {
		t.Fatalf("new code = %v, %v", got, err)
	}
	if got, err := store.Verify(ctx, "a@example.com", "222222"); err != nil || got != signincode.VerifyExpired {
		t.Fatalf("spent code = %v, %v", got, err)
	}
	if err := store.Issue(ctx, "b@example.com", "333333"); err != nil {
		t.Fatal(err)
	}
	server.FastForward(10 * time.Minute)
	if got, err := store.Verify(ctx, "b@example.com", "333333"); err != nil || got != signincode.VerifyExpired {
		t.Fatalf("expired code = %v, %v", got, err)
	}
}

func TestWrongTryCapAndAtomicSingleSpend(t *testing.T) {
	store, _ := testStore(t)
	ctx := context.Background()
	if err := store.Issue(ctx, "a@example.com", "123456"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 4; i++ {
		got, err := store.Verify(ctx, "a@example.com", "000000")
		if err != nil || got != signincode.VerifyWrong {
			t.Fatalf("try %d = %v, %v", i+1, got, err)
		}
	}
	if got, err := store.Verify(ctx, "a@example.com", "000000"); err != nil || got != signincode.VerifyExpired {
		t.Fatalf("fifth try = %v, %v", got, err)
	}
	if err := store.Issue(ctx, "b@example.com", "654321"); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	results := make(chan signincode.VerifyResult, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			got, err := store.Verify(ctx, "b@example.com", "654321")
			if err != nil {
				t.Error(err)
				return
			}
			results <- got
		}()
	}
	wg.Wait()
	close(results)
	correct, expired := 0, 0
	for result := range results {
		if result == signincode.VerifyCorrect {
			correct++
		}
		if result == signincode.VerifyExpired {
			expired++
		}
	}
	if correct != 1 || expired != 1 {
		t.Fatalf("correct=%d expired=%d", correct, expired)
	}
}
