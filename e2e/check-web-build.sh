#!/usr/bin/env bash
# Usage: check-web-build.sh <web url> <signed-out web url>
# Fails unless this checkout's stack serves both URLs from a build of the current sources.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

read -r served_url served_signed_out_url served_hash 2>/dev/null < "$SERVED_WEB_BUILD" || true
if ! process_running web || ! process_running web-signed-out ||
	[ "${served_url:-}" != "$1" ] || [ "${served_signed_out_url:-}" != "$2" ]; then
	log "$1 and $2 are not served by the stack from $ROOT_DIR; run e2e/up.sh and Playwright with the same E2E_* variables, and change the ports if another checkout holds them"
	exit 1
fi
if [ "$served_hash" != "$(web_sources_hash)" ]; then
	log "the running web build does not match the sources; run e2e/up.sh again"
	exit 1
fi
