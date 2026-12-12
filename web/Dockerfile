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
COPY --from=deps /app /app
COPY web web
COPY packages packages
RUN pnpm --filter web build

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY web/package.json web/package.json
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --store-dir /pnpm/store --frozen-lockfile --prod --filter web...
COPY --from=build /app/packages/core/src packages/core/src
COPY --from=build /app/web/build web/build
COPY --from=build /app/web/public web/public
EXPOSE 3000
CMD ["pnpm", "--filter", "web", "start"]
