# Web source map upload (opt-in)

Provide the operator key and the variables shown in the local upload command.

- Operator key — a personal API key (`phx_...`) scoped to error tracking,
  not the public project token. Locally via `POSTHOG_CLI_API_KEY`; in
  Docker via a BuildKit secret mount. Never a build argument, never
  committed, never written to disk by the script.

## Local commands

```sh
CHIPIN_WEB_SOURCEMAPS=1 pnpm --filter web build

CHIPIN_WEB_SOURCEMAPS=1 \
  POSTHOG_CLI_HOST=https://us.posthog.com \
  POSTHOG_CLI_PROJECT_ID=12345 \
  POSTHOG_CLI_API_KEY=phx_... \
  CHIPIN_RELEASE=$(git rev-parse HEAD) \
  sh scripts/sourcemaps/upload-sourcemaps.sh web/build/client
```

Do not deploy the build directory between the two commands: it contains
public maps until the script runs.

During injection, the pinned CLI contacts the configured host to create or look up the release.

## GitHub Actions setup

Repository variables `CHIPIN_SOURCEMAPS_UPLOAD=1`, `POSTHOG_CLI_HOST` and
`POSTHOG_CLI_PROJECT_ID`, plus secret `POSTHOG_CLI_API_KEY`. Removing the
variable restores the default publish.
