# ChipIn web

## Getting started

From the repository root:

```bash
pnpm install
cp web/.env.example web/.env
pnpm --filter web dev
```

Set `LOCAL_AUTH_BYPASS=true` in both `api/.env` and `web/.env` to sign in as
the local development person without Google credentials.

Enable `MOBILE_EXPO_GO_REDIRECTS=true` in `web/.env` only for Expo Go development. A deployed instance with this setting can hand a sign-in code to any `exp://` host.

## Routes

See [the route definitions](app/routes.ts).
