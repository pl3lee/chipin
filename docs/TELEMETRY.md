# Instance telemetry contract

Never ship a project key or a fallback to the official instance in code, builds, workflow defaults or examples. Send only explicitly supported payloads to known collector protocols.

## Signals

Count authentication failures from the original server request status. A rejected session may prevent the client report from arriving.

Keep free text, dynamic paths, URLs, queries, bodies, credentials, names, financial data and images out of diagnostic payloads.

## Replay and UX

Verify native masking and screen transitions against a test collector before enabling native replay. Keep native crash collection off because its queue cannot reliably be isolated across projects.

Restrict replay to demonstrably safe signed-in screens. Fail closed wherever masking or isolation cannot be verified.

Update privacy and store disclosures before rollout.

Keep feature flags dormant until there is a feature to gate.

## Operations

No automatic spend.

Verify with fake independent destinations including disabled and server-switch tests before production rollout.

Operational and event data may share a project with other apps. Exclude historical untagged data to prevent false attribution.

Use a separate new-issue alert when available. The hosted project may restrict that feature. Do not substitute every exception for a new issue.

Disabling all external telemetry requires provider off, logs false and OTEL_ENABLED false.
