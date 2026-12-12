#!/bin/sh
# Regression tests for the opt-in web source map upload.
# Uses a fake posthog-cli for gating/validation, and the real posthog-cli
# (when installed) against a loopback stub for injection, with a fake upload.
set -u

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH='' cd -- "$SCRIPT_DIR/../.." && pwd)
SCRIPT="$SCRIPT_DIR/upload-sourcemaps.sh"
PASS=0
FAIL=0

pass() { PASS=$((PASS + 1)); printf 'ok - %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf 'FAIL - %s\n' "$1"; }
check() { # check <name> <command...>
    name=$1
    shift
    if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name"; fi
}

TMP=$(mktemp -d)
trap 'kill "${STUB_PID:-}" 2>/dev/null; rm -rf "$TMP"' EXIT INT TERM
STUB_PID=""

FIXTURE="$TMP/fixture"
FAKE_LOG="$TMP/fake.log"
FAKE_BIN="$TMP/fake-posthog-cli"
cat > "$FAKE_BIN" <<'EOF'
#!/bin/sh
printf 'args:%s\n' "$*" >> "$FAKE_LOG"
printf 'key:%s project:%s host:%s\n' \
    "$([ -n "${POSTHOG_CLI_API_KEY:-}" ] && echo present || echo absent)" \
    "${POSTHOG_CLI_PROJECT_ID:-absent}" "${POSTHOG_CLI_HOST:-absent}" >> "$FAKE_LOG"
dir=""
prev=""
for arg in "$@"; do
    [ "$prev" = "-d" ] || [ "$prev" = "--directory" ] && dir=$arg
    prev=$arg
done
case "$*" in
    *"sourcemap inject"*)
        find "$dir" -name '*.js' | while IFS= read -r js; do
            [ -f "$js.map" ] || continue
            printf '\n//# chunkId=11111111-2222-5333-8444-555555555555\n' >> "$js"
            sed -i 's/^{"version"/{"chunk_id":"11111111-2222-5333-8444-555555555555","version"/' "$js.map"
        done
        ;;
    *"sourcemap upload"*)
        if find "$dir" -name '*.map' | grep -q .; then echo 'upload-saw-map:yes' >> "$FAKE_LOG"; else echo 'upload-saw-map:no' >> "$FAKE_LOG"; fi
        if [ "${FAKE_UPLOAD_FAIL:-}" = "1" ]; then exit 9; fi
        ;;
esac
exit 0
EOF
chmod +x "$FAKE_BIN"

make_fixture() {
    rm -rf "$FIXTURE"
    mkdir -p "$FIXTURE/assets"
    printf 'console.log("hi");\nconsole.log("sourceMappingURL=keep-me");\n//# sourceMappingURL=assets/app.js.map\n' > "$FIXTURE/assets/app.js"
    printf '{"version":3,"file":"app.js","sources":["app.ts"],"sourcesContent":["console.log(1)"],"names":[],"mappings":"AAAA"}' > "$FIXTURE/assets/app.js.map"
    : > "$FAKE_LOG"
}

run_script() { # run_script <fixture-dir> [VAR=value ...]
    dir=$1
    shift
    env -i PATH="$PATH" HOME="$TMP/home" FAKE_LOG="$FAKE_LOG" "$@" sh "$SCRIPT" "$dir"
}

BASE_ENV="POSTHOG_CLI_BIN=$FAKE_BIN CHIPIN_RELEASE=deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"

# --- Static contract: Vite, Dockerfile, workflow ---
check "vite config gates sourcemaps on CHIPIN_WEB_SOURCEMAPS" grep -q "CHIPIN_WEB_SOURCEMAPS" "$REPO_ROOT/web/vite.config.ts"
check "vite config mentions sourcemap" grep -q "sourcemap" "$REPO_ROOT/web/vite.config.ts"
check "Dockerfile pins @posthog/cli@0.19.2" grep -q "@posthog/cli@0.19.2" "$REPO_ROOT/web/Dockerfile"
check "Dockerfile installs the CLI only when opted in" grep -Fq 'if [ "$CHIPIN_WEB_SOURCEMAPS" = "1" ]; then npm install' "$REPO_ROOT/web/Dockerfile"
check "Dockerfile has no always-built sourcemap-cli stage" sh -c '! grep -q "AS sourcemap-cli" "$1"' _ "$REPO_ROOT/web/Dockerfile"
check "Dockerfile uses buildkit secret mount" grep -q "type=secret,id=posthog_cli_api_key" "$REPO_ROOT/web/Dockerfile"
no_secret_arg() { ! grep -Eq '^(ARG|ENV)[[:space:]].*POSTHOG_CLI_API_KEY' "$1"; }
check "Dockerfile never takes the key as ARG or ENV" no_secret_arg "$REPO_ROOT/web/Dockerfile"
check "Dockerfile runs the upload script in the build stage" grep -q "scripts/sourcemaps/upload-sourcemaps.sh" "$REPO_ROOT/web/Dockerfile"
check "Dockerfile strips maps from the whole build output" grep -Fq "find web/build -name '*.map' -delete" "$REPO_ROOT/web/Dockerfile"
check "workflow reads the opt-in variable" grep -q "CHIPIN_SOURCEMAPS_UPLOAD" "$REPO_ROOT/.github/workflows/publish-images.yml"
check "workflow passes the key only as a build secret" grep -q "secrets.POSTHOG_CLI_API_KEY" "$REPO_ROOT/.github/workflows/publish-images.yml"
workflow_gated() { grep -q "chipin-web" "$1" && grep -q "github.ref == 'refs/heads/main'" "$1" && grep -q "repository.fork" "$1"; }
check "workflow gates upload to the web image on main, never forks" workflow_gated "$REPO_ROOT/.github/workflows/publish-images.yml"
check "workflow disables image cache for upload builds" grep -q "steps.sourcemaps.outputs.cache_to" "$REPO_ROOT/.github/workflows/publish-images.yml"

# --- Default: no opt-in, nothing happens ---
make_fixture
run_script "$FIXTURE" $BASE_ENV POSTHOG_CLI_HOST=https://example.invalid POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1
rc=$?
[ "$rc" -eq 0 ] && pass "default (no opt-in) exits 0" || fail "default (no opt-in) exits 0 (rc=$rc)"
[ ! -s "$FAKE_LOG" ] && pass "default (no opt-in) never calls the CLI" || fail "default (no opt-in) never calls the CLI"
grep -q "sourceMappingURL" "$FIXTURE/assets/app.js" && [ -f "$FIXTURE/assets/app.js.map" ] && pass "default leaves artifacts untouched" || fail "default leaves artifacts untouched"

# --- Opt-in with incomplete or unsafe settings fails closed ---
for case_desc in missing-host missing-key non-numeric-project http-host http-localhost-suffix http-ip-suffix http-bad-port host-backslash host-whitespace credentialed-host; do
    make_fixture
    case "$case_desc" in
        missing-host) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        missing-key) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=https://example.invalid POSTHOG_CLI_PROJECT_ID=12345 > "$TMP/out" 2>&1 ;;
        non-numeric-project) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=https://example.invalid POSTHOG_CLI_PROJECT_ID=12a45 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        http-host) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=http://example.com POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        http-localhost-suffix) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=http://localhost.example.org POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        http-ip-suffix) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=http://127.0.0.1.evil.example POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        http-bad-port) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=http://127.0.0.1:99999 POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        host-backslash) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 'POSTHOG_CLI_HOST=https://example.invalid\@evil.example' POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        host-whitespace) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 'POSTHOG_CLI_HOST=https://exa mple.invalid' POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
        credentialed-host) run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=https://user:pass@example.invalid POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1 ;;
    esac
    rc=$?
    [ "$rc" -ne 0 ] && pass "opt-in with $case_desc fails" || fail "opt-in with $case_desc fails (rc=$rc)"
    [ ! -s "$FAKE_LOG" ] && pass "opt-in with $case_desc never calls the CLI" || fail "opt-in with $case_desc never calls the CLI"
    [ -f "$FIXTURE/assets/app.js.map" ] && pass "opt-in with $case_desc keeps the map" || fail "opt-in with $case_desc keeps the map"
done

# --- Opt-in complete (key from env): inject, fake upload, strip ---
make_fixture
run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=https://example.invalid POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1
rc=$?
[ "$rc" -eq 0 ] && pass "opt-in complete exits 0" || fail "opt-in complete exits 0 (rc=$rc: $(cat "$TMP/out"))"
grep -q "sourcemap inject" "$FAKE_LOG" && grep -q "sourcemap upload" "$FAKE_LOG" && pass "opt-in injects then uploads" || fail "opt-in injects then uploads"
grep -q "upload-saw-map:yes" "$FAKE_LOG" && pass "upload runs before maps are removed" || fail "upload runs before maps are removed"
grep -q "key:present" "$FAKE_LOG" && pass "key reaches the CLI via environment" || fail "key reaches the CLI via environment"
! grep -q "phx_fixture_fake_not_real" "$FAKE_LOG" && pass "key value never logged" || fail "key value never logged"
! grep -q "phx_fixture_fake_not_real" "$TMP/out" && pass "key value never printed" || fail "key value never printed"
grep -q "chunkId=" "$FIXTURE/assets/app.js" && pass "injected chunk id present in JS" || fail "injected chunk id present in JS"
! grep -q "^//# sourceMappingURL=" "$FIXTURE/assets/app.js" && pass "standalone sourceMappingURL comment stripped" || fail "standalone sourceMappingURL comment stripped"
grep -q "sourceMappingURL=keep-me" "$FIXTURE/assets/app.js" && pass "code containing sourceMappingURL survives" || fail "code containing sourceMappingURL survives"
[ ! -f "$FIXTURE/assets/app.js.map" ] && pass "map removed after upload" || fail "map removed after upload"

# --- Opt-in complete (key from secret file, as in Docker) ---
make_fixture
printf 'phx_fixture_fake_not_real\n' > "$TMP/secret"
run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=https://example.invalid POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY_FILE="$TMP/secret" > "$TMP/out" 2>&1
rc=$?
[ "$rc" -eq 0 ] && grep -q "key:present" "$FAKE_LOG" && [ ! -f "$FIXTURE/assets/app.js.map" ] && pass "key from secret file works and map removed" || fail "key from secret file works and map removed (rc=$rc)"

# --- Opt-in complete over exact loopback host with port ---
make_fixture
run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 POSTHOG_CLI_HOST=http://localhost:8443 POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1
rc=$?
[ "$rc" -eq 0 ] && pass "opt-in over http://localhost:8443 exits 0" || fail "opt-in over http://localhost:8443 exits 0 (rc=$rc)"

# --- Upload failure: build fails, maps kept ---
make_fixture
run_script "$FIXTURE" $BASE_ENV CHIPIN_WEB_SOURCEMAPS=1 FAKE_UPLOAD_FAIL=1 POSTHOG_CLI_HOST=https://example.invalid POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1
rc=$?
[ "$rc" -ne 0 ] && pass "upload failure exits nonzero" || fail "upload failure exits nonzero (rc=$rc)"
[ -f "$FIXTURE/assets/app.js.map" ] && pass "upload failure keeps the map" || fail "upload failure keeps the map"

# --- Real CLI inject against a loopback stub, fake upload ---
if command -v posthog-cli >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then
    REAL_CLI=$(command -v posthog-cli)
    mkdir -p "$TMP/stub" "$TMP/capture"
    cat > "$TMP/stub/stub.py" <<'EOF'
import http.server, json, sys
class H(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        self._send(404, {"detail": "not found"})
    def do_POST(self):
        n = int(self.headers.get("Content-Length", "0"))
        try:
            req = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            req = {}
        self._send(201, {
            "id": "00000000-0000-4000-8000-000000000001",
            "hash_id": req.get("hash_id"),
            "project": req.get("project"),
            "version": req.get("version"),
            "created_at": "2026-01-01T00:00:00Z",
            "metadata": {},
        })
    def log_message(self, *a):
        pass
srv = http.server.HTTPServer(("127.0.0.1", 0), H)
with open(sys.argv[1], "w") as fh:
    fh.write(str(srv.server_address[1]))
srv.serve_forever()
EOF
    cat > "$TMP/wrapper" <<EOF
#!/bin/sh
printf 'args:%s\n' "\$*" >> "$FAKE_LOG"
dir=""
prev=""
for arg in "\$@"; do
    [ "\$prev" = "-d" ] || [ "\$prev" = "--directory" ] && dir=\$arg
    prev=\$arg
done
case "\$*" in
    *"sourcemap upload"*)
        find "\$dir" -name '*.map' | while IFS= read -r m; do cp "\$m" "$TMP/capture/"; done
        echo 'upload:fake' >> "$FAKE_LOG"
        ;;
    *) exec "$REAL_CLI" "\$@" ;;
esac
EOF
    chmod +x "$TMP/wrapper"
    python3 "$TMP/stub/stub.py" "$TMP/stub/port" &
    STUB_PID=$!
    tries=0
    while [ ! -s "$TMP/stub/port" ] && [ "$tries" -lt 50 ]; do tries=$((tries + 1)); sleep 0.1; done
    PORT=$(cat "$TMP/stub/port")
    make_fixture
    mkdir -p "$TMP/home"
    run_script "$FIXTURE" "POSTHOG_CLI_BIN=$TMP/wrapper" CHIPIN_RELEASE=deadbeefdeadbeefdeadbeefdeadbeefdeadbeef CHIPIN_WEB_SOURCEMAPS=1 "POSTHOG_CLI_HOST=http://127.0.0.1:$PORT" POSTHOG_CLI_PROJECT_ID=12345 POSTHOG_CLI_API_KEY=phx_fixture_fake_not_real > "$TMP/out" 2>&1
    rc=$?
    kill "$STUB_PID" 2>/dev/null
    STUB_PID=""
    [ "$rc" -eq 0 ] && pass "real inject exits 0" || fail "real inject exits 0 (rc=$rc: $(cat "$TMP/out"))"
    js_id=$(sed -n 's/.*chunkId=\([0-9a-fA-F-]*\).*/\1/p' "$FIXTURE/assets/app.js" | head -n 1)
    map_id=$(sed -n 's/.*"chunk_id":"\([0-9a-fA-F-]*\)".*/\1/p' "$TMP/capture/app.js.map" 2>/dev/null | head -n 1)
    [ -n "$js_id" ] && [ "$js_id" = "$map_id" ] && pass "real inject: JS chunkId matches map chunk_id ($js_id)" || fail "real inject: JS chunkId matches map chunk_id (js='$js_id' map='$map_id')"
    grep -q 'upload:fake' "$FAKE_LOG" && pass "real inject: upload intercepted by fake" || fail "real inject: upload intercepted by fake"
    [ ! -f "$FIXTURE/assets/app.js.map" ] && pass "real inject: map removed after fake upload" || fail "real inject: map removed after fake upload"
    ls "$TMP/home" 2>/dev/null | grep -q posthog && fail "real inject: no credentials written to disk" || pass "real inject: no credentials written to disk"
else
    printf 'skip - real posthog-cli integration (posthog-cli or python3 missing)\n'
fi

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
