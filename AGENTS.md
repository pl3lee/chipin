# ChipIn agent guide

Before changing behaviour, read [CONTEXT.md](CONTEXT.md), [the API contract](docs/SPEC.md), and [the UX rules](docs/UX.md). For API work, see [api/AGENTS.md](api/AGENTS.md).
Before changing queries, mutations, optimistic updates or React state on either client, read [the client state rules](docs/client-state.md).
When a feature changes the API, update the API and docs/SPEC.md first, then each client.

Ship user-facing features on web and mobile in the same change. Use native mobile patterns such as stacks, sheets, and pickers.

Put domain rules that both clients need in `packages/core` (`@chipin/core`) and import them from there.

If a feature cannot work or has no purpose on one platform, record the reason in "Platform differences" in [mobile/README.md](mobile/README.md) and in the PR description.
