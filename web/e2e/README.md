# Web end-to-end suite

```bash
e2e/up.sh
pnpm --filter web exec playwright test                 # all three projects
pnpm --filter web exec playwright test --project=chromium
pnpm --filter web exec playwright test e2e/friends.spec.ts --project=webkit
```

## Exploratory runs

[Bombadil](https://github.com/antithesishq/bombadil) clicks and types at random and checks the
properties in [`bombadil/specification.ts`](bombadil/specification.ts) after every step: balances
add up, pages fit the viewport, no request fails on the server, and nothing logs an error.

```bash
pnpm --filter web exec playwright install chromium     # once
e2e/up.sh
pnpm --filter web test:explore                         # one minute from each start page
BOMBADIL_TIME_LIMIT=5m pnpm --filter web test:explore -g "group balances"
```

The `explore` workflow runs it every night. Runs are random, so pull requests run it only when they
change the explorer itself.

A failure leaves `bombadil.log` and a trace per run in `bombadil/.output/`. From `web/`, step
through a trace with `pnpm exec bombadil browser inspect <run.bin>`. Cover each confirmed bug with a
Playwright spec, because the next random run may not reach it.

## Continuous integration

Keep duration-based sharding. An expensive spec can dominate a shard when Playwright divides work by file.

## Locators

Prefer roles and accessible names. When a control lacks a stable accessible name, fix the control.

## Not covered, and why

- Real Google sign-in requires provider credentials and the consent screen.
- The landing page’s signup-closed banner and open-in-app card lack browser coverage. The signed-out web app can reach both.
- List-based conversion restore covers the mutation shared by the detail sheet.
- Default-currency payment coverage exercises the form shared by other currencies.
