#!/bin/sh
# Opt-in PostHog source map upload for the web build. Does nothing unless
# CHIPIN_WEB_SOURCEMAPS=1. The operator key arrives via the environment or
# a BuildKit secret file, is passed to the CLI the same way, and is never
# printed or written anywhere by this script.
set -eu

[ "${CHIPIN_WEB_SOURCEMAPS:-}" = "1" ] || exit 0

fail() {
    printf 'sourcemap upload: %s\n' "$1" >&2
    exit 1
}

[ "$#" -eq 1 ] || fail "expected one directory argument"
dir=$1
[ -d "$dir" ] || fail "directory not found: $dir"

host=${POSTHOG_CLI_HOST:-}
project_id=${POSTHOG_CLI_PROJECT_ID:-}
release=${CHIPIN_RELEASE:-}
[ -n "$host" ] || fail "POSTHOG_CLI_HOST is required when source map upload is on"
[ -n "$project_id" ] || fail "POSTHOG_CLI_PROJECT_ID is required when source map upload is on"
[ -n "$release" ] || fail "CHIPIN_RELEASE is required when source map upload is on"
case "$project_id" in
    *[!0-9]*) fail "POSTHOG_CLI_PROJECT_ID must be numeric" ;;
esac

case "$host" in
    *\\*|*" "*|*"	"*|*"?"*|*"#"*|*"@"*) fail "POSTHOG_CLI_HOST must not contain backslashes, whitespace, credentials, query or fragment" ;;
    *"://"*) ;;
    *) fail "POSTHOG_CLI_HOST must be an absolute URL" ;;
esac
host=${host%/}
scheme=${host%%://*}
rest=${host#*://}
authority=${rest%%/*}
[ -n "$authority" ] || fail "POSTHOG_CLI_HOST must have a host"
hostname=$authority
port=
has_port=0
case "$authority" in
    \[*\]:*)
        hostname=${authority%%\]*}]
        port=${authority##*]:}
        has_port=1
        ;;
    \[*\]) ;;
    *:*)
        hostname=${authority%%:*}
        port=${authority#*:}
        has_port=1
        ;;
esac
if [ "$has_port" = "1" ]; then
    case "$port" in
        ""|*[!0-9]*) fail "POSTHOG_CLI_HOST port must be numeric" ;;
    esac
    port_num=$(printf '%s' "$port" | sed 's/^0*//')
    [ -n "$port_num" ] || port_num=0
    [ "${#port_num}" -le 5 ] || fail "POSTHOG_CLI_HOST port out of range"
    if ! [ "$port_num" -ge 1 ] || ! [ "$port_num" -le 65535 ]; then
        fail "POSTHOG_CLI_HOST port out of range"
    fi
fi
case "$scheme" in
    https) [ -n "$hostname" ] || fail "POSTHOG_CLI_HOST must have a host" ;;
    http)
        case "$hostname" in
            localhost|127.0.0.1|'[::1]') ;;
            *) fail "POSTHOG_CLI_HOST must use https (http is allowed only on exact loopback hosts)" ;;
        esac
        ;;
    *) fail "POSTHOG_CLI_HOST must use https (http is allowed only on exact loopback hosts)" ;;
esac

key=${POSTHOG_CLI_API_KEY:-}
if [ -n "${POSTHOG_CLI_API_KEY_FILE:-}" ]; then
    [ -f "$POSTHOG_CLI_API_KEY_FILE" ] || fail "POSTHOG_CLI_API_KEY_FILE not found"
    key=$(head -n 1 "$POSTHOG_CLI_API_KEY_FILE" | tr -d '\r')
fi
[ -n "$key" ] || fail "a PostHog operator key is required (POSTHOG_CLI_API_KEY or POSTHOG_CLI_API_KEY_FILE)"
case "$key" in
    *\\*|*" "*|*"	"*) fail "operator key must not contain backslashes or whitespace" ;;
esac
case "$key" in
    phx_?*) ;;
    *) fail "operator key must be a personal API key (phx_...) scoped for error tracking" ;;
esac

export POSTHOG_CLI_HOST="$host"
export POSTHOG_CLI_PROJECT_ID="$project_id"
export POSTHOG_CLI_API_KEY="$key"

cli=${POSTHOG_CLI_BIN:-posthog-cli}
"$cli" sourcemap inject --directory "$dir" --release-name chipin-web --release-version "$release"
"$cli" sourcemap upload --directory "$dir" --release-name chipin-web --release-version "$release"

find "$dir" -type f -name '*.map' -exec rm -f {} +
find "$dir" -type f -name '*.js' | while IFS= read -r file; do
    sed -e '/^[[:space:]]*\/\/[#@][[:space:]]*sourceMappingURL=/d' -e '/^[[:space:]]*\/\*[@#][[:space:]]*sourceMappingURL=/d' "$file" > "$file.sourcemap-tmp"
    mv "$file.sourcemap-tmp" "$file"
done
[ -z "$(find "$dir" -name '*.map' -print -quit)" ] || fail "source maps remain in $dir"

printf 'source maps uploaded; local maps removed from %s\n' "$dir"
