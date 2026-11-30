#!/usr/bin/env bash
# Usage: ios-verify.sh APP. Fails unless APP holds the JS, assets and app config of
# the checkout.
set -euo pipefail
app="$(cd "$1" && pwd)"
cd "$(dirname "$0")/../.."
commit="$(git rev-parse HEAD)"

head -c 8 "$app/main.jsbundle" | xxd -p | grep -qx c61fbc03c103191f ||
	{ echo "::error::main.jsbundle is not Hermes bytecode"; exit 1; }
grep -qa "chipin-build-commit:$commit" "$app/main.jsbundle" ||
	{ echo "::error::the bundle is not built from $commit"; exit 1; }
[ "$(grep -ao 'chipin-build-commit:[0-9a-f]\{40\}' "$app/main.jsbundle" | sort -u | wc -l | tr -d ' ')" = 1 ] ||
	{ echo "::error::the bundle holds more than one commit"; exit 1; }

work="$(mktemp -d)"
npx expo config --type public --json > "$work/config.json"
node -e '
const fs = require("fs")
const [embedded, expected] = process.argv.slice(1).map((f) => JSON.parse(fs.readFileSync(f, "utf8")))
const dropped = new Set(["_internal", "sdkVersion", "platforms"])
const pick = (config) => JSON.stringify(Object.entries(config).filter(([key]) => !dropped.has(key)).sort())
if (pick(embedded) !== pick(expected)) {
  console.error("::error::app.config differs from the checkout\n" + pick(embedded) + "\n" + pick(expected))
  process.exit(1)
}' "$app/EXConstants.bundle/app.config" "$work/config.json"

entry="$(node -p 'require.resolve("expo-router/entry")')"
# The bundle names each asset it loads by its content hash.
npx expo export:embed --platform ios --dev false --entry-file "${entry:?}" \
	--bundle-output "$work/main.js" --assets-dest "$work/expected" > "$work/export.log"
(cd "$work/expected" && find . -type f | sort | xargs shasum -a 256) > "$work/expected.sum"
[ -s "$work/expected.sum" ] || { echo "::error::no assets were exported"; exit 1; }
(cd "$app" && shasum -a 256 -c "$work/expected.sum" > /dev/null) ||
	{ echo "::error::the assets differ from the checkout"; exit 1; }
codesign --verify --strict "$app"
echo "verified: $commit, $(wc -l < "$work/expected.sum" | tr -d ' ') assets"
