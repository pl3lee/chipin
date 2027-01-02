#!/usr/bin/env bash
# Fails unless this checkout's stack is running and serves a build of the current sources.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

if ! process_running web || ! process_running web-signed-out; then
	log "the web app on port ${E2E_WEB_PORT} was not started from $ROOT_DIR; run e2e/up.sh, with its own ports if another checkout holds these"
	exit 1
fi
hash="$(web_sources_hash)"
if [ "$(cat "$SERVED_WEB_BUILD" 2>/dev/null)" != "$hash" ]; then
	log "the running web build does not match the sources; run e2e/up.sh again"
	exit 1
fi
