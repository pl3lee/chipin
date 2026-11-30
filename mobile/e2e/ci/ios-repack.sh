#!/usr/bin/env bash
# Usage: ios-repack.sh SOURCE_APP OUTPUT_APP. Puts the JS, assets and app config of
# the checkout into a native app that is already built.
set -euo pipefail
source_app="$(cd "$1" && pwd)"
mkdir -p "$(dirname "$2")"
output="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"

rm -rf "$source_app/main.jsbundle" "$source_app/assets" "$output"
pnpm exec repack-app --platform ios --source-app "$source_app" \
	--working-directory "$work/repack" --output "$output" --embed-bundle-assets --verbose .
codesign --force --sign - --preserve-metadata=identifier,entitlements,flags "$output"
