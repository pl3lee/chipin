# ChipIn agent guide

Read [`CONTEXT.md`](CONTEXT.md) for the domain language, [`docs/SPEC.md`](docs/SPEC.md) for the
API contract, and [`docs/UX.md`](docs/UX.md) for the screen rules before you change behaviour.

## Ship every feature on web and mobile

ChipIn has two clients on one API: the web app in `web/` and the Expo app in `mobile/`. A
user-facing feature ships on both in the same change: the API and `docs/SPEC.md` first, then
each client after it regenerates its Orval client with `pnpm --filter <web|mobile> api:generate`, which first regenerates the shared schema types in `packages/core/src/generated/model` — the only generated model folder — with `pnpm --filter @chipin/core api:generate`.
Build the mobile version natively (stacks, sheets, share sheet, pickers), not as a copy of the web
layout.
Shared domain rules live in `packages/core` (`@chipin/core`, plain TypeScript with no React or platform code); both clients import them from there.

A feature stays on one platform only when it cannot work or has no purpose on the other, for
example the camera on web or an OAuth consent page on mobile. Record each such exception, with its
reason, in "Platform differences" in [`mobile/README.md`](mobile/README.md) and in the PR
description.

The repository's agent skills live in [`.agents/skills/`](.agents/skills/), and `.claude` is a link
to `.agents`; `chipin-dev-stack` starts and drives a local stack.

## Pin every action

Pin each action in `.github/workflows` to a full commit SHA with a `# vX.Y.Z` version comment,
because the repository rejects unpinned actions. Dependabot keeps the pins current.
