# syntax=docker/dockerfile:1.7

# The build context is the repository root: the web workspace lives in web/ and
# the pnpm lockfile and workspace file are at the root.
FROM node:22-alpine AS base
WORKDIR /app
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT="0"
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY web/package.json web/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --store-dir /pnpm/store --frozen-lockfile

FROM base AS build
ARG CHIPIN_WEB_SOURCEMAPS=
ARG POSTHOG_CLI_HOST=
ARG POSTHOG_CLI_PROJECT_ID=
ARG CHIPIN_RELEASE=
COPY --from=deps /app /app
COPY web web
COPY packages packages
COPY scripts/sourcemaps scripts/sourcemaps
RUN --mount=type=secret,id=posthog_cli_api_key \
    if [ "$CHIPIN_WEB_SOURCEMAPS" = "1" ]; then npm install --global --no-audit --no-fund @posthog/cli@0.19.2; fi \
    && CHIPIN_WEB_SOURCEMAPS="$CHIPIN_WEB_SOURCEMAPS" pnpm --filter web build \
    && CHIPIN_WEB_SOURCEMAPS="$CHIPIN_WEB_SOURCEMAPS" \
       POSTHOG_CLI_HOST="$POSTHOG_CLI_HOST" \
       POSTHOG_CLI_PROJECT_ID="$POSTHOG_CLI_PROJECT_ID" \
       POSTHOG_CLI_API_KEY_FILE=/run/secrets/posthog_cli_api_key \
       CHIPIN_RELEASE="$CHIPIN_RELEASE" \
       sh scripts/sourcemaps/upload-sourcemaps.sh web/build/client \
    && find web/build -name '*.map' -delete

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY web/package.json web/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --store-dir /pnpm/store --frozen-lockfile --prod --filter web...
COPY --from=build /app/web/build web/build
COPY --from=build /app/web/public web/public
COPY web/server.js web/server.js
EXPOSE 3000
CMD ["pnpm", "--filter", "web", "start"]
