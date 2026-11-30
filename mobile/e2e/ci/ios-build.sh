#!/usr/bin/env bash
# Builds the simulator app from scratch into mobile/.derived-data.
set -euo pipefail
cd "$(dirname "$0")/../.."

npx expo prebuild --clean --platform ios
cd ios
xcodebuild \
	-workspace ChipIn.xcworkspace \
	-scheme ChipIn \
	-configuration Release \
	-sdk iphonesimulator \
	-destination 'generic/platform=iOS Simulator' \
	-derivedDataPath ../.derived-data \
	CODE_SIGN_IDENTITY=- \
	ARCHS=arm64 \
	CLANG_ENABLE_EXPLICIT_MODULES=NO \
	COMPILER_INDEX_STORE_ENABLE=NO \
	build
