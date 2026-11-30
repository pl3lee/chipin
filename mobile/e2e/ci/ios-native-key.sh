#!/usr/bin/env bash
# Prints the key of the native iOS app: equal keys mean that only JS differs.
set -euo pipefail
cd "$(dirname "$0")/../.."

fingerprint="$(pnpm exec fingerprint fingerprint:generate --platform ios --preset strict |
	node -e 'const {hash, sources} = JSON.parse(require("fs").readFileSync(0, "utf8"));
		if (!/^[0-9a-f]{40}$/.test(hash) || sources.length < 20) process.exit(1);
		console.log(hash)')"
xcode="$(xcodebuild -version)"
cd ..
paths="$(git -c core.quotepath=off ls-files --error-unmatch -- package.json pnpm-lock.yaml \
	pnpm-workspace.yaml patches mobile/package.json mobile/app.config.ts mobile/plugins \
	mobile/assets mobile/eas.json mobile/e2e/ci/ios-native-key.sh mobile/e2e/ci/ios-build.sh)"
files="$(printf '%s\n' "${paths:?}" | tr '\n' '\0' | xargs -0 shasum -a 256)"

inputs="$(printf '%s\n' "${fingerprint:?}" "${ImageOS:?}" "${ImageVersion:?}" \
	"${EXPO_PUBLIC_DEFAULT_SERVER_URL:?}" "${xcode:?}" "${files:?}")"
hash="$(printf '%s' "${inputs:?}" | shasum -a 256 | cut -c1-40)"
printf 'ios-native-%s\n' "${hash:?}"
