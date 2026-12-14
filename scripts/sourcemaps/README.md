# Web source map upload (opt-in)

Off by default: no source maps are built, `@posthog/cli` is not fetched,
no key is needed, and the runner image never contains maps. Opt in
locally with `CHIPIN_WEB_SOURCEMAPS=1`, or in CI by setting repository
variable `CHIPIN_SOURCEMAPS_UPLOAD=1` (upload then runs only for the
`chipin-web` image on `refs/heads/main`, never on forks or the API image,
and with the image cache disabled).

Required settings, with no defaults:

- `POSTHOG_CLI_HOST` — e.g. `https://us.posthog.com`. HTTPS is required;
  HTTP is accepted only for exactly `localhost`, `127.0.0.1` or `[::1]`,
  with an optional valid port. Backslashes, whitespace, embedded
  credentials, query and fragment are rejected.
- `POSTHOG_CLI_PROJECT_ID` — numeric.
- Operator key — a personal API key (`phx_...`) scoped to error tracking,
  not the public project token. Locally via `POSTHOG_CLI_API_KEY`; in
  Docker via a BuildKit secret mount. Never a build argument, never
  committed, never written to disk by the script.
- `CHIPIN_RELEASE` — the release to bind maps and chunk IDs to (CI uses
  the commit SHA).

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
public maps until the script runs. The script injects chunk IDs with the
pinned `@posthog/cli@0.19.2`, uploads, then deletes the maps and strips
standalone `sourceMappingURL` comment lines. On upload failure it exits
nonzero and keeps the maps. Without the opt-in it exits 0 and calls
nothing. In Docker the CLI is installed only when opted in, inside the
same build-layer RUN that creates and strips the maps.

Note: the pinned CLI contacts the configured host during injection to
create/look up the release; that is expected in a real upload.

## GitHub Actions setup

Repository variables `CHIPIN_SOURCEMAPS_UPLOAD=1`, `POSTHOG_CLI_HOST` and
`POSTHOG_CLI_PROJECT_ID`, plus secret `POSTHOG_CLI_API_KEY`. Removing the
variable restores the default publish.

## Tests

```sh
sh scripts/sourcemaps/upload-sourcemaps.test.sh
```

A fake CLI covers gating and validation; when a real `posthog-cli` is
installed, injection runs against a loopback stub with the upload
intercepted by a fake — no real credentials, nothing leaves the machine.
