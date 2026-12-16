package emailcode

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/pl3lee/chipin/api/internal/domain/signincode"
	"github.com/redis/go-redis/v9"
)

type SignInCodeRepositoryImpl struct{ redis redis.Cmdable }

func NewSignInCodeRepository(client redis.Cmdable) *SignInCodeRepositoryImpl {
	return &SignInCodeRepositoryImpl{redis: client}
}

func addressKey(address string) string {
	digest := sha256.Sum256([]byte(address))
	return "email-sign-in:" + hex.EncodeToString(digest[:])
}
func codeHash(code string) string {
	digest := sha256.Sum256([]byte(code))
	return hex.EncodeToString(digest[:])
}

// verifyScript compares fixed-length digests without early exit and spends the code atomically.
var verifyScript = redis.NewScript(`
local stored = redis.call('HGET', KEYS[1], 'hash')
if not stored then return 2 end
local tries = tonumber(redis.call('HGET', KEYS[1], 'tries') or '0')
local diff = 0
if string.len(stored) == string.len(ARGV[1]) then
  for i = 1, string.len(stored) do
    if string.byte(stored, i) ~= string.byte(ARGV[1], i) then diff = 1 end
  end
else
  diff = 1
end
if diff == 0 then redis.call('DEL', KEYS[1]); return 0 end
tries = tries + 1
if tries >= 5 then redis.call('DEL', KEYS[1]); return 2 end
redis.call('HSET', KEYS[1], 'tries', tries)
return 1
`)

func (s *SignInCodeRepositoryImpl) Issue(ctx context.Context, address, code string) error {
	key := addressKey(address)
	if err := s.redis.HSet(ctx, key, "hash", codeHash(code), "tries", 0).Err(); err != nil {
		return fmt.Errorf("write sign-in code: %w", err)
	}
	_, err := s.redis.Expire(ctx, key, 10*time.Minute).Result()
	if err != nil {
		return fmt.Errorf("issue sign-in code: %w", err)
	}
	return nil
}

func (s *SignInCodeRepositoryImpl) Delete(ctx context.Context, address string) error {
	if err := s.redis.Del(ctx, addressKey(address)).Err(); err != nil {
		return fmt.Errorf("delete sign-in code: %w", err)
	}
	return nil
}

func (s *SignInCodeRepositoryImpl) Verify(ctx context.Context, address, code string) (signincode.VerifyResult, error) {
	computed := codeHash(code)
	result, err := verifyScript.Run(ctx, s.redis, []string{addressKey(address)}, computed).Int()
	if err != nil {
		return signincode.VerifyExpired, fmt.Errorf("verify sign-in code: %w", err)
	}
	return signincode.VerifyResult(result), nil
}
