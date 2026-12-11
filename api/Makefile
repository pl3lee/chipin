GO ?= go

APP_PKG := ./cmd/api
BIN_DIR := bin
BIN := $(BIN_DIR)/api
GOLANGCI_LINT := $(BIN_DIR)/golangci-lint
GOLANGCI_LINT_VERSION_FILE := .golangci-lint-version
GOLANGCI_LINT_VERSION := $(shell tr -d '[:space:]' < $(GOLANGCI_LINT_VERSION_FILE))
GOLANGCI_LINT_VERSION_NUMBER := $(patsubst v%,%,$(GOLANGCI_LINT_VERSION))
POSTGRES_DSN ?= postgres://chipin:chipin@localhost:54329/chipin?sslmode=disable
TEST_POSTGRES_PORT ?= 55442
TEST_POSTGRES_HOST ?= localhost
TEST_POSTGRES_USER ?= chipin
TEST_POSTGRES_PASSWORD ?= chipin
TEST_POSTGRES_DATABASE ?= chipin
TEST_POSTGRES_OPTIONS ?= sslmode=disable
TEST_DOCKER_POSTGRES_CONTAINER ?= chipin-api-test-postgres
TEST_PACKAGES ?= ./...

.PHONY: tools up down dev run seed seed-reset build fmt lint ensure-golangci-lint generate sqlc mocks openapi migrate-up migrate-down test test-unit test-integration test-integration-external test-integration-db-up test-integration-db-down

tools:
	$(GO) install tool

up:
	docker compose up -d

down:
	docker compose down

dev:
	$(GO) tool air -c .air.toml

run:
	$(GO) run $(APP_PKG)

seed:
	LOCAL_AUTH_BYPASS=1 $(GO) run ./cmd/seed

seed-reset:
	LOCAL_AUTH_BYPASS=1 $(GO) run ./cmd/seed -reset

build:
	mkdir -p $(BIN_DIR)
	$(GO) build -o $(BIN) $(APP_PKG)

fmt:
	$(GO) fmt ./...

lint: ensure-golangci-lint
	$(GOLANGCI_LINT) run

ensure-golangci-lint:
	@mkdir -p $(BIN_DIR)
	@installed_version=""; \
	if [ -x "$(GOLANGCI_LINT)" ]; then \
		installed_version=$$("$(GOLANGCI_LINT)" version 2>/dev/null | sed -n 's/^golangci-lint has version \([^ ]*\) .*/\1/p'); \
	fi; \
	if [ "$$installed_version" != "$(GOLANGCI_LINT_VERSION_NUMBER)" ]; then \
		echo "Installing golangci-lint $(GOLANGCI_LINT_VERSION)"; \
		curl -sSfL https://golangci-lint.run/install.sh | sh -s -- -b "$(BIN_DIR)" "$(GOLANGCI_LINT_VERSION)"; \
	fi

generate: sqlc mocks openapi

sqlc:
	$(GO) tool sqlc generate

mocks:
	$(GO) tool mockery --config .mockery.yaml

openapi:
	$(GO) run ./cmd/openapi

migrate-up:
	$(GO) tool goose -dir migrations postgres "$(POSTGRES_DSN)" up

migrate-down:
	$(GO) tool goose -dir migrations postgres "$(POSTGRES_DSN)" down

test: test-unit test-integration

test-unit:
	$(GO) test ./...

test-integration-db-up:
	@docker rm -fv $(TEST_DOCKER_POSTGRES_CONTAINER) >/dev/null 2>&1 || true
	docker run -d --name $(TEST_DOCKER_POSTGRES_CONTAINER) \
		-e POSTGRES_DB=$(TEST_POSTGRES_DATABASE) \
		-e POSTGRES_USER=$(TEST_POSTGRES_USER) \
		-e POSTGRES_PASSWORD=$(TEST_POSTGRES_PASSWORD) \
		-p $(TEST_POSTGRES_PORT):5432 \
		--tmpfs /var/lib/postgresql/data \
		postgres:17-alpine >/dev/null
	@for i in $$(seq 1 30); do \
		if docker exec $(TEST_DOCKER_POSTGRES_CONTAINER) pg_isready -h 127.0.0.1 -U $(TEST_POSTGRES_USER) -d $(TEST_POSTGRES_DATABASE) >/dev/null 2>&1; then \
			exit 0; \
		fi; \
		sleep 1; \
	done; \
	echo "test postgres did not become ready"; \
	exit 1

test-integration-db-down:
	@docker rm -fv $(TEST_DOCKER_POSTGRES_CONTAINER) >/dev/null 2>&1 || true

test-integration:
	set -e; \
	trap '$(MAKE) test-integration-db-down >/dev/null 2>&1 || true' EXIT; \
	$(MAKE) test-integration-db-up; \
	$(MAKE) test-integration-external

# The tests change a database the test cache cannot see, so they always run.
test-integration-external:
	TEST_POSTGRES_HOST="$(TEST_POSTGRES_HOST)" \
	TEST_POSTGRES_PORT="$(TEST_POSTGRES_PORT)" \
	TEST_POSTGRES_USER="$(TEST_POSTGRES_USER)" \
	TEST_POSTGRES_PASSWORD="$(TEST_POSTGRES_PASSWORD)" \
	TEST_POSTGRES_DATABASE="$(TEST_POSTGRES_DATABASE)" \
	TEST_POSTGRES_OPTIONS="$(TEST_POSTGRES_OPTIONS)" \
	$(GO) test -tags=integration -count=1 $(TEST_PACKAGES)
