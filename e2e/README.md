# ChipIn end-to-end harness

```bash
e2e/up.sh      # build and start everything, wait until discovery answers, exit 0
e2e/reset.sh   # re-seed the data between tests or files
e2e/down.sh    # stop everything
```

## Ports and environment

Source [`e2e/lib.sh`](lib.sh) in shell suites to share harness defaults.

## How each suite uses it

| Suite | Origin to use |
| --- | --- |
| web Playwright, Chromium and WebKit | `http://127.0.0.1:15173` |
| web Playwright, specs that start signed out | `http://127.0.0.1:15174` (`E2E_SIGNED_OUT_WEB_URL`) |
| Maestro on an Android emulator | `http://10.0.2.2:15173` |
| Maestro on an iOS simulator | `http://127.0.0.1:15173` |

See the [web suite](../web/e2e/README.md) and the [mobile suite](../mobile/e2e/README.md).

## Troubleshooting

- Read logs under `e2e/.run/logs/` when a step fails; `e2e/down.sh` leaves them in place.
