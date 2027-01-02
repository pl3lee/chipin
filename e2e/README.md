# ChipIn end-to-end harness

```bash
e2e/up.sh      # build and start everything, wait until discovery answers, exit 0
e2e/reset.sh   # re-seed the data between tests or files
e2e/down.sh    # stop everything
```

## Ports and environment

Source [`e2e/lib.sh`](lib.sh) in shell suites to share harness defaults.
For a second stack, change every `*_PORT` variable, including both signed-out ports.

## How each suite uses it

| Suite | Origin to use |
| --- | --- |
| web Playwright, Chromium and WebKit | `http://127.0.0.1:15173` |
| web Playwright, specs that start signed out | `http://127.0.0.1:15174` (`E2E_SIGNED_OUT_WEB_URL`) |
| web Bombadil exploration | `http://127.0.0.1:15173` |
| Maestro on an Android emulator | `http://10.0.2.2:15173` |
| Maestro on an iOS simulator | `http://127.0.0.1:15173` |

See the [web suite](../web/e2e/README.md) and the [mobile suite](../mobile/e2e/README.md).

## Troubleshooting

- The stack serves a production web build. After changing `web` or `packages`, run `e2e/up.sh` again; Playwright refuses to run against an older build or a stack from another checkout.
- Read logs under `e2e/.run/logs/` when a step fails; `e2e/down.sh` leaves them in place.
- Test sign-in applies `needs_onboarding` only when it creates the person.
- After `e2e/reset.sh`, reload any open browser tab before checking seeded data.
- `e2e/down.sh` leaves dev ports 8080, 5180 and 8081 and the `chipin-app` Compose project alone.
