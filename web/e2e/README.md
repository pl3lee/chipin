# Web end-to-end suite

```bash
e2e/up.sh
pnpm --filter web exec playwright test                 # all three projects
pnpm --filter web exec playwright test --project=chromium
pnpm --filter web exec playwright test e2e/friends.spec.ts --project=webkit
```

## Continuous integration

Keep duration-based sharding. An expensive spec can dominate a shard when Playwright divides work by file.

## Locators

Prefer roles and accessible names. When a control lacks a stable accessible name, fix the control.

## Not covered, and why

- Real Google sign-in requires provider credentials and the consent screen.
- The landing page’s signup-closed banner and open-in-app card lack browser coverage. The signed-out web app can reach both.
- List-based conversion restore covers the mutation shared by the detail sheet.
- Default-currency payment coverage exercises the form shared by other currencies.
