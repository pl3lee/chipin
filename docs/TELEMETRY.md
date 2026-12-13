# Instance telemetry contract

The connected ChipIn API controls telemetry. A fresh install has no external destinations.
Never ship a project key or a fallback to the official instance in code, builds, workflow defaults or examples.
Each installation supplies its own destination. The API keeps secrets private. Use only the active
origin, stop reporting before switching, discard previous queues and identities, and require fresh
discovery before starting. Fail closed if discovery fails or settings are missing. An operator can
choose a PostHog-compatible endpoint, any OTLP/HTTP log collector, both or neither.
An alternative provider can consume safe events and failures as OTLP records. Native replay needs
a compatible recorder. Do not send arbitrary SDK payloads to an unknown protocol.

## Configuration and discovery

Keep POSTHOG_PROJECT_TOKEN and POSTHOG_HOST as the public ingest key and base URL.
TELEMETRY_PROVIDER is off, posthog or otlp for events and errors. Default to posthog only
when a key is set for backwards compatibility, otherwise off. TELEMETRY_EVENTS and
TELEMETRY_ERRORS independently default true with a provider. TELEMETRY_LOGS defaults false
and enables operational OTLP logs independent of the provider. Require an explicit
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT for these logs or the otlp provider. Use standard
OTEL_EXPORTER_OTLP_LOGS_HEADERS only on the server. Never inherit the generic OTLP headers
for logs. Reject known personal key formats in the public project-token setting before
startup and omit them from discovery even if a config was constructed directly.
Keep existing OTEL_ENABLED independent
for traces and metrics. TELEMETRY_REPLAY_RATE defaults 0, fraction 0..1, PostHog only.
TELEMETRY_ENVIRONMENT defaults local, TELEMETRY_RELEASE defaults unknown.
Use config.Config fields TelemetryProvider string, TelemetryEvents, TelemetryErrors, TelemetryLogs bool,
TelemetryReplayRate float64, TelemetryEnvironment, TelemetryRelease string. Resolve in config.Load.
Config.AnalyticsConfigured() means events or errors active. For logical checks use resolved fields.

GET /v1/server retains analytics (legacy posthog_token, posthog_host or null, only advertise
legacy when both events and errors use PostHog). Add telemetry object with provider, events,
errors, logs, replay_rate, environment, release, posthog_token and posthog_host. Always include
all fields, empty strings for unavailable PostHog destination. Supply public host and key only
when needed. Web mobile discovery mirrors telemetry unchanged. Updated clients use telemetry
exclusively. No raw collector addresses, headers or private keys in discovery.

POST /v1/telemetry accepts an authenticated session's small bounded JSON body. Required
platform (web, web_server, ios, android) and event (api_failed, network_failed, upload_failed,
auth_failed, slow_request, unexpected_error, onboarding_completed, settle_up_started,
expense_submission_failed, receipt_upload_failed). Optional status (100..599), duration_ms
(0..600000), request_id (UUID). Return 204. Enforce gates server-side, limit volume and avoid
logging the relay itself. Clients send operational diagnostics through this endpoint when logs
enabled, unexpected_error for OTLP errors only, and the last four events for product analytics
when enabled. Use session principal ID, never client supplied identity. No recursive retries.
Route product events through the same gateway as server events. Keep diagnostics and
SSR reports off the user request path with bounded, best-effort delivery. A 401 can
invalidate the reporting session itself. Use the original server request status for
auth failure counts and keep client auth_failed reports best effort and session-only.
For PostHog errors use sanitized SDK exceptions on clients and SSR. Server issues X-Request-ID
UUID on all API responses and web preserves it.

## Signals

The recorder package exposes analytics.Record(ctx context.Context, recorder Recorder, distinctID string,
event Event, platform string) for additional product events. Use an optional extended interface
to preserve existing mocks. ExtendedRecorder adds RecordEvent(context.Context, string, Event,
string, EventProperties) with no return. A plain Recorder handles the four legacy events only
and ignores additional events. The observability package exposes WithRequestID(ctx context.Context,
id string) context.Context and RequestID(ctx context.Context) string, plus Signal(ctx context.Context,
kind string, name string, attrs ...slog.Attr) for safe structured OTLP events and errors
(kind "event" or "error"). This path is independent of the operational logs gate.
Operational client reports use slog.WarnContext with fixed message "client diagnostic" and
attributes platform, event, status, duration_ms, request_id and user_id. Event/error attributes
use user_id, platform, provider, kind, split_method and in_group as applicable.

Read resolved telemetry switches only from config.Config. The exporter reads standard OTEL
transport variables. Signal accepts only the listed server and client product event names for
event, and internal_error, panic or unexpected_error for error. Drop unknown names.
Use stable classes in shared error and panic logs even on stdout. Keep safe stack frames only.

Keep signed_up, group_created, expense_added, settle_up_recorded. Record sign_in_completed,
invite_created, invite_accepted, group_joined, expense_edited, expense_deleted and receipt_uploaded
at successful server transitions. No business data beyond existing categorical fields.
An invite is created on group creation and link rotation. Only fresh invite joins and claims
count as accepted and joined. Adding someone else is not their own join. Count real provider
sign-ins, excluding bypass and review accounts. Never construct a PostHog client for OTLP,
off or replay-only server reporting. Include release, environment and available request ID
on PostHog events and exceptions. Serve discovery with no-store so gate changes propagate.
Only internal person ID, fixed event names, platform, service, environment, release, request ID,
method, route template, status, duration, severity, stable error class and sanitized stack frames
may accompany diagnostics. Never include free text, dynamic paths, URLs, query, bodies,
credentials, names, financial data or images. Avoid forwarding raw exceptions or console output.
Keep JSON stdout and bounded asynchronous export. Sample ordinary successful traffic to control
volume, retain slow requests (>= 1000ms), failures and worker warnings.

## Replay and UX

Both clients import the following from @chipin/core/telemetry. Telemetry is the generated
TelemetryBody narrowed to provider "posthog" | "otlp" | "off". parseTelemetry(value: unknown)
returns Telemetry or null for absent, malformed, inconsistent or fully disabled discovery.
Use HTTPS for PostHog (allow HTTP only on loopback), reject embedded credentials, query and
fragment. Keep logs-only with provider off valid. TelemetryPlatform and TelemetryEvent are
literal unions from the relay above. buildReport(config: Telemetry | null, platform: TelemetryPlatform,
event: TelemetryEvent, details?: { status?: number, duration_ms?: number, request_id?: string })
returns a fresh ReportBody or null. diagnosticEvents(method: string, path: string, status: number | null,
durationMs: number) returns TelemetryEvent[] for API calls (null means network failure, no aborts).
Skip the relay, discovery and health, expected validation failures and routine 4xx. Include
auth_failed on 401, classify uploads and expense writes, add corresponding product failure
events on network errors and 5xx. Never return the path. replayEligible(config: Telemetry | null,
consented: boolean, sessionSample: number) returns boolean using a sample in [0,1).

Emit slow_request only on successes. On receipt upload network or server failure use
upload_failed in place of api_failed or network_failed and also emit receipt_upload_failed
when events are enabled. Never emit a product failure on 4xx. Invalid details drop the report.
Require empty PostHog credentials for other providers. Reject active PostHog configurations
without a key or with unsafe host settings at startup. OTLP URLs must be absolute HTTP(S)
destinations with no embedded credentials or fragments. The per-person relay limit is 120/min.

Both clients offer a Settings switch for masked session replay only if advertised. Default off,
explicit consent scoped to server, account and device. Explain destination, sampling and revocation.
Reconfirm consent on destination change. Pending discovery does not erase a saved choice.
Obtain fresh discovery for each mobile sign-in, including on the same server, and discard
any previous session's reporting state synchronously. Never record touch coordinates on mobile.
Native replay also requires a build with EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY=true
after verifying native masking and screen transitions against a test collector. Keep
the recorder and its consent control off in standard mobile builds until then.
Disable native crash collection because its queue cannot reliably be isolated across projects.
In one launch never reassign a native recorder to a second project. A restart is needed.
Stop on opt out, sign out, server change or entering sensitive screens. Sample once per session,
never exceed operator rate. Restrict to demonstrably safe signed-in screens, mask text, inputs
and images, disable network payloads, console capture, third party plugins and automatic interaction
analytics. Exclude authentication, invite/claim, receipt and editor flows. Fail closed where
masking or isolation cannot be verified. Update privacy and store disclosures before rollout.
Keep feature flags dormant until there is a feature to gate.

## Operations

Set deployment release to image SHA. Source map uploads and provisioning use explicit operator
credentials only, never publish maps with public assets. Provide repeatable setup for health,
growth and UX dashboards and alerts for errors, failures and latency. No automatic spend.
Verify with fake independent destinations including disabled and server-switch tests before
production rollout.

PostHog event insights may use only the named product events and $exception. Operational
and event data may share a project with other apps. Tag every PostHog product event and
exception with application=chipin and scope all insights by that event property. Scope
operational alerts by service.name=chipin-api and deployment.environment.name=production.
Historical untagged data is excluded to prevent false attribution. Operational
signals belong in Logs. Configure log alerts for 5xx spikes, requests slower than 2 seconds
and repeated worker errors. Use a separate new-issue alert when available. The hosted
project may restrict that feature. Do not substitute every exception for a new issue.
Disabling all external telemetry requires provider off, logs false and OTEL_ENABLED false.
