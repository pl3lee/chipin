#!/usr/bin/env bash
# Fails when the web build the stack serves is older than the sources.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

hash="$(web_sources_hash)"
if ! web_build_matches "$hash"; then
	log "the web build does not match the sources; run e2e/up.sh again"
	exit 1
fi
