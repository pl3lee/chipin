# syntax=docker/dockerfile:1.7

# The build context is the repository root, so every path below is api/-prefixed.
FROM golang:1.26-bookworm AS builder
WORKDIR /app

COPY api/go.mod api/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
RUN --mount=type=cache,target=/go/pkg/mod \
  --mount=type=cache,target=/root/.cache/go-build \
  GOBIN=/out go install github.com/pressly/goose/v3/cmd/goose@v3.27.0

COPY api/ ./
RUN --mount=type=cache,target=/go/pkg/mod \
  --mount=type=cache,target=/root/.cache/go-build \
  CGO_ENABLED=0 go build -o /out/chipin-api ./cmd/api
# The App Review admin command ships in the same image, so the operator runs it
# on the production database with docker compose run.
RUN --mount=type=cache,target=/go/pkg/mod \
  --mount=type=cache,target=/root/.cache/go-build \
  CGO_ENABLED=0 go build -o /out/chipin-review-account ./cmd/review-account

FROM debian:bookworm-slim AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates wget \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /out/chipin-api /usr/local/bin/chipin-api
COPY --from=builder /out/chipin-review-account /usr/local/bin/review-account
COPY --from=builder /out/goose /usr/local/bin/goose
COPY --from=builder /app/migrations ./migrations

EXPOSE 8080
CMD ["chipin-api"]
