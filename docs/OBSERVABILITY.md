
# Observability and instance telemetry

Operator guide for ChipIn telemetry. The binding contract is
docs/TELEMETRY.md; this file is the short how-to. Deploy defaults live
in deploy/.env.api.example and deploy/README.md.

## Model

A fresh install sends nothing. Each installation picks its own
destination: PostHog, any OTLP/HTTP collector, both, or neither.
Clients learn the destination from GET /v1/server discovery on the
active origin only, stop before switching servers, discard the old
queue/identity, and fail closed when discovery fails.

Discovery does include the public ingest token and ingest host
(telemetry.posthog_token / telemetry.posthog_host) when the posthog
provider has events or errors on; that key can only ingest. It never
includes personal API keys, the OTLP endpoint, or OTLP headers. There
is no shipped key and no fallback to the official instance. The
production project serves several apps, so every provisioned insight
filters on event property application=chipin (the tag is being
added across apps; an app's events appear only once it sends it).

Two different streams, do not confuse them:

- PostHog events (provider posthog, events gate): product events
  including the product failures expense_submission_failed and
  receipt_upload_failed, plus $exception from error tracking.
- Logs (TELEMETRY_LOGS=true, independent of provider): operational
  records including client diagnostics api_failed, network_failed,
  auth_failed, slow_request, upload_failed, unexpected_error (OTLP
  errors only), server request logs (status, duration_ms), signals and
  worker errors (error_class). These are not PostHog events; never
  build PostHog insights on them.

## Server controls (deploy/.env.api, then restart api)

| Setting | Default | Meaning |
| --- | --- | --- |
| TELEMETRY_PROVIDER | empty: posthog only if a token is set, else off | off / posthog / otlp for events and errors |
| TELEMETRY_EVENTS, TELEMETRY_ERRORS | true with a provider | independent gates |
| TELEMETRY_LOGS | false | operational OTLP logs; needs the endpoint below |
| OTEL_EXPORTER_OTLP_LOGS_ENDPOINT | empty | required (API refuses to start) for otlp provider or TELEMETRY_LOGS=true |
| OTEL_EXPORTER_OTLP_LOGS_HEADERS | empty | standard key=value list; server only. Logs never inherit the generic OTEL_EXPORTER_OTLP_HEADERS; set this explicitly |
| OTEL_ENABLED | false | independent traces/metrics switch |
| TELEMETRY_REPLAY_RATE | 0 | replay sample 0..1, PostHog only, plus client consent |
| TELEMETRY_ENVIRONMENT / TELEMETRY_RELEASE | local / unknown | production compose sets release from CHIPIN_SHA |
| POSTHOG_PROJECT_TOKEN / POSTHOG_HOST | empty / https://us.i.posthog.com | public ingest key and host (EU: https://eu.i.posthog.com) |

PostHog as the logs destination (US; swap eu for EU):

    TELEMETRY_PROVIDER=posthog
    TELEMETRY_LOGS=true
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=https://us.i.posthog.com/i/v1/logs
    OTEL_EXPORTER_OTLP_LOGS_HEADERS=Authorization=Bearer phc_...

That header uses the public project token, not a personal API key.
Credentials in the generic OTEL_EXPORTER_OTLP_HEADERS are
not inherited for logs; always set OTEL_EXPORTER_OTLP_LOGS_HEADERS.
For another collector, use its /v1/logs URL and its auth header the
same way. Verify against a throwaway collector first, including the
disabled case (nothing arriving when provider and logs are off).

## Kill switch (full)

Provider off alone is not the whole switch, because an empty provider
defaults back to posthog when a token remains. To stop everything:

    TELEMETRY_PROVIDER=off
    TELEMETRY_LOGS=false
    TELEMETRY_REPLAY_RATE=0
    POSTHOG_PROJECT_TOKEN=
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=
    OTEL_EXPORTER_OTLP_LOGS_HEADERS=
    OTEL_ENABLED=false

Restart api. Server-side reporting stops at once; clients stop on the
next discovery. Provisioned PostHog objects remain until you disable
or delete them there.

## PostHog setup

1. One PostHog project per installation; note project id and region.
2. Set the $0 cap before enabling ingestion: Organization settings,
   Billing, for each product used (events, error tracking, logs,
   replay if enabled) choose Set billing limit and enter 0. The free
   allowance still works; overage is dropped, not charged. This is a
   UI setting with no documented API; re-check after org changes.
   Exception: Logs custom retention cannot be capped (official docs),
   so keep Logs retention short if you enable it.
3. Provision (below), then set the server controls and restart api.

### Provisioning: dashboards, exception alert, logs alerts

scripts/telemetry/provision_posthog.py (Python 3 stdlib), dry run by
default (no key, no requests, prints JSON plan):

    python3 scripts/telemetry/provision_posthog.py --dry-run --project-id 12345

Apply with a personal API key held in your shell only (scopes:
dashboard:write, insight:write, alert:write, logs:write; write
includes read). Host is the app host (https://us.posthog.com or
https://eu.posthog.com), not the ingest host. POSTHOG_ALERT_USER_IDS
subscribes users to the exception alert; without it that alert is
created disabled.

    POSTHOG_PERSONAL_API_KEY=phx_... POSTHOG_ALERT_USER_IDS=7 python3 scripts/telemetry/provision_posthog.py --apply --project-id 12345

Re-running converges by exact name (PATCH on drift, never duplicates).
Insights carry a chipin-provisioned tag and are adopted only with it;
a same-name object without it is refused, not hijacked. Tests use a local mock only:

    python3 -m unittest discover -s scripts/telemetry

Created:

- Dashboards ChipIn - Health ($exception only; operations are logs),
  ChipIn - Growth, ChipIn - UX (onboarding, settle-up started vs
  recorded, expense_submission_failed + receipt_upload_failed).
- Growth extras: Active people (distinct people per day signing in /
  adding expenses, dau math), Signup to first expense (funnel
  signed_up then expense_added), Retention (weekly: signed_up cohort
  returning with expense_added). Check funnel/retention windows in
  the UI after first apply.
- Insight alert ChipIn alert - exception spike (daily $exception
  above --exception-threshold, on the exceptions insight).
- Logs alerts on POST /api/projects/{id}/logs/alerts/ (threshold
  count above N within --window-minutes, serviceNames chipin-api,
  resource attribute deployment.environment.name=production,
  scalar filter values): API 5xx spike (severity error,
  log_attribute status > 499), API latency over 2s (duration_ms >
  2000 by default), repeated worker errors (error_class
  worker_error, severities warn, error and fatal). Logs alerts
  take no subscriber list; configure destinations in the PostHog UI.
  They need logs actually flowing (TELEMETRY_LOGS=true), and the
  filters matching in the Logs explorer, before enabling.

### New-issue alerts (Error Tracking, when supported)

Real new-issue alerting is an Error Tracking alert on the lifecycle
event $error_tracking_issue_created (also reopened/spiking variants),
delivered as an internal_destination HogFunction to Slack or a
webhook. Create it in the PostHog UI (Error Tracking alerts) once the
feature is available on the project: pick the destination explicitly,
and list existing error-tracking alerts first to avoid duplicates.
Our project returned 403 feature unavailable for this when checked, so
the script does not create one and does not fake it with a threshold.
Until it is available, the $exception spike alert plus the Error
Tracking issue list (sorted by first seen) is the signal.

## Limitations

- Sampling: ordinary successful traffic is sampled; failures, slow
  requests and worker warnings are retained. Counts are directional.
- Logs alert filters assume service.name chipin-api (the OTEL
  default; changed by OTEL_SERVICE_NAME), deployment.environment.name
  production, and numeric status / duration_ms log attributes.
  Confirm one matching entry in Logs before trusting an alert.
- Funnel and retention insights use default windows; adjust in the UI.
- Replay: TELEMETRY_REPLAY_RATE is the server/web setting. Native
  mobile replay is separate and exists only in builds made with
  EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true, after verifying
  native masking and screen transitions against a test collector.
  Standard mobile builds keep the recorder and its consent control
  off regardless of the rate; raising the rate alone never enables
  native replay. Source-map uploads remain separate operator work
  with explicit credentials.

## Troubleshooting

- Provisioning 401/403/404: key, scopes (dashboard/insight/alert/logs
  write), project id, or region host mismatch (app host, not ingest).
- API refuses to start: posthog active without token/host, or otlp /
  TELEMETRY_LOGS without OTEL_EXPORTER_OTLP_LOGS_ENDPOINT. Errors name
  the setting, never its value.
- Empty tiles: check provider and gates, that the token/host are this
  installation project, and that the $0 cap is not reached.
- Logs alerts never fire: logs not flowing to PostHog (TELEMETRY_LOGS
  and endpoint), service name mismatch, or attribute type mismatch.
