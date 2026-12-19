package emailcode

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/signincode"
	"github.com/redis/go-redis/v9"
)

type SendLimitRepositoryImpl struct {
	redis redis.Cmdable
	now   func() time.Time
}

func NewSendLimitRepository(client redis.Cmdable) *SendLimitRepositoryImpl {
	return &SendLimitRepositoryImpl{redis: client, now: time.Now}
}

var limitScript = redis.NewScript(`
local now = tonumber(ARGV[1])
local member = ARGV[2]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 3600000)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now - 3600000)
local addressHour = redis.call('ZCARD', KEYS[1])
local globalHour = redis.call('ZCARD', KEYS[2])
local recent = redis.call('ZCOUNT', KEYS[1], now - 60000 + 1, '+inf')
if recent >= 1 or addressHour >= 5 or globalHour >= 200 then return 0 end
redis.call('ZADD', KEYS[1], now, member)
redis.call('ZADD', KEYS[2], now, member)
redis.call('PEXPIRE', KEYS[1], 3600000)
redis.call('PEXPIRE', KEYS[2], 3600000)
return 1
`)

func (l *SendLimitRepositoryImpl) Allow(ctx context.Context, normalizedAddress string) (signincode.LimitResult, error) {
	digest := sha256.Sum256([]byte(normalizedAddress))
	addressKey := "email-send-limit:address:" + hex.EncodeToString(digest[:])
	now := l.now().UnixMilli()
	member := uuid.NewString() //nolint:forbidigo // not a row ID
	result, err := limitScript.Run(ctx, l.redis, []string{addressKey, "email-send-limit:global"}, now, member).Int()
	if err != nil {
		return signincode.LimitRefused, fmt.Errorf("reserve email send limit: %w", err)
	}
	if result == 0 {
		return signincode.LimitRefused, nil
	}
	return signincode.LimitAllowed, nil
}
