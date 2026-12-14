
#!/usr/bin/env python3
"""Provision ChipIn PostHog dashboards, insights and alerts. Stdlib only.

Dry run is the default and makes no requests:

    python3 scripts/telemetry/provision_posthog.py --dry-run

Apply (creates or updates in place; safe to re-run):

    POSTHOG_PERSONAL_API_KEY=phx_... POSTHOG_PROJECT_ID=12345 \
    POSTHOG_ALERT_USER_IDS=7 \
    python3 scripts/telemetry/provision_posthog.py --apply

Endpoints (app host https://us.posthog.com or https://eu.posthog.com,
Authorization: Bearer <personal API key>, write scopes include read):
POST/GET/PATCH /api/projects/{id}/dashboards/      (dashboard:write)
POST/GET/PATCH /api/projects/{id}/insights/        (insight:write)
POST/GET/PATCH /api/projects/{id}/alerts/          (alert:write)
POST/GET/PATCH /api/projects/{id}/logs/alerts/     (logs:write)

Only real PostHog product events and $exception become insights here.
Client diagnostics (api_failed, network_failed, auth_failed,
slow_request, upload_failed, unexpected_error) are logs, not PostHog
events: they are covered by the logs alerts below, which need
TELEMETRY_LOGS=true with an OTLP endpoint on the server (for PostHog
itself: https://us.i.posthog.com/i/v1/logs). Product failure events
(expense_submission_failed, receipt_upload_failed) are real events.

Every insight is scoped to event property application=chipin (the
production project serves several apps). Ownership: insights carry
the chipin-provisioned tag and are adopted only with it (or the older
description marker); dashboards are adopted only when they match or
hold such an insight. Unrelated same-name objects are refused.
Alert names live in the reserved ChipIn namespace and match by name.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

MARKER = "scripts/telemetry/provision_posthog.py"
INSIGHT_TAG = "chipin-provisioned"
APP_PROPERTY = {"key": "application", "operator": "exact", "type": "event", "value": ["chipin"]}

DASHBOARDS = [
    {"name": "ChipIn - Health", "description": "Error tracking health for ChipIn."},
    {"name": "ChipIn - Growth", "description": "Acquisition, activation and engagement for ChipIn."},
    {"name": "ChipIn - UX", "description": "Onboarding and settle-up completion for ChipIn."},
]


def event_node(event, math="total"):
    return {"kind": "EventsNode", "event": event, "math": math, "properties": [dict(APP_PROPERTY)]}


def trends(series, interval="day"):
    return {"kind": "InsightVizNode", "source": {"kind": "TrendsQuery", "interval": interval, "series": series}}


def funnel(first, second):
    return {"kind": "InsightVizNode", "source": {
        "kind": "FunnelsQuery",
        "funnelsFilter": {"funnelVizType": "steps", "funnelOrderType": "ordered"},
        "series": [event_node(first), event_node(second)],
    }}


def retention_entity(event):
    return {"type": "events", "id": event, "properties": [dict(APP_PROPERTY)]}


def retention_query(target, returning):
    return {"kind": "InsightVizNode", "source": {
        "kind": "RetentionQuery",
        "retentionFilter": {
            "period": "Week",
            "totalIntervals": 8,
            "targetEntity": retention_entity(target),
            "returningEntity": retention_entity(returning),
        },
    }}


# (dashboard name, insight name, description, query)
INSIGHTS = [
    ("ChipIn - Health", "ChipIn - Exceptions", "$exception events captured in Error Tracking.", trends([event_node("$exception")])),
    ("ChipIn - Growth", "ChipIn - Sign-ups", "New sign-ups and completed sign-ins.", trends([event_node("signed_up"), event_node("sign_in_completed")])),
    ("ChipIn - Growth", "ChipIn - Active people", "Distinct people per day who signed in or added an expense.", trends([event_node("sign_in_completed", math="dau"), event_node("expense_added", math="dau")])),
    ("ChipIn - Growth", "ChipIn - Signup to first expense", "Signed-up people who went on to add an expense.", funnel("signed_up", "expense_added")),
    ("ChipIn - Growth", "ChipIn - Retention", "Weekly retention of signed-up people who return to add expenses.", retention_query("signed_up", "expense_added")),
    ("ChipIn - Growth", "ChipIn - Groups and invites", "Groups created or joined, and invites created or accepted.", trends([event_node("group_created"), event_node("group_joined"), event_node("invite_created"), event_node("invite_accepted")])),
    ("ChipIn - Growth", "ChipIn - Expenses", "Expenses added, edited and deleted.", trends([event_node("expense_added"), event_node("expense_edited"), event_node("expense_deleted")])),
    ("ChipIn - Growth", "ChipIn - Settlements and receipts", "Payments recorded and receipts uploaded.", trends([event_node("settle_up_recorded"), event_node("receipt_uploaded")])),
    ("ChipIn - UX", "ChipIn - Onboarding completed", "People who completed First Run.", trends([event_node("onboarding_completed")])),
    ("ChipIn - UX", "ChipIn - Settle-up started vs recorded", "Settle-ups started by clients against payments recorded.", trends([event_node("settle_up_started"), event_node("settle_up_recorded")])),
    ("ChipIn - UX", "ChipIn - Submission failures", "expense_submission_failed and receipt_upload_failed events.", trends([event_node("expense_submission_failed"), event_node("receipt_upload_failed")])),
]


ENV_PROPERTY = {"key": "deployment.environment.name", "type": "log_resource_attribute", "value": "production", "operator": "exact"}


def log_prop(key, operator, value):
    return {"key": key, "operator": operator, "type": "log_attribute", "value": value}


def log_alert_payloads(args):
    def make_filters(prop, severity=None):
        result = {
            "serviceNames": ["chipin-api"],
            "filterGroup": {"type": "AND", "values": [{"type": "AND", "values": [dict(ENV_PROPERTY), prop]}]},
        }
        if severity:
            result["severityLevels"] = severity
        return result
    common = {"enabled": True, "threshold_operator": "above",
              "window_minutes": args.window_minutes,
              "evaluation_periods": 1, "datapoints_to_alarm": 1, "cooldown_minutes": 0}
    return [
        dict(common, name="ChipIn log alert - API 5xx spike",
             filters=make_filters(log_prop("status", "gt", 499), severity=["error"]),
             threshold_count=args.api_5xx_count),
        dict(common, name="ChipIn log alert - API latency over 2s",
             filters=make_filters(log_prop("duration_ms", "gt", args.latency_ms_threshold)),
             threshold_count=args.latency_count),
        dict(common, name="ChipIn log alert - repeated worker errors",
             filters=make_filters(log_prop("error_class", "exact", "worker_error"), severity=["warn", "error", "fatal"]),
             threshold_count=args.worker_error_count),
    ]


def exception_alert_payload(insight_id, subscribed_users, threshold):
    return {
        "name": "ChipIn alert - exception spike",
        "insight": insight_id,
        "enabled": bool(subscribed_users),
        "subscribed_users": list(subscribed_users),
        "calculation_interval": "daily",
        "condition": {"type": "absolute_value"},
        "config": {"type": "TrendsAlertConfig", "series_index": 0},
        "threshold": {"configuration": {"type": "absolute", "bounds": {"upper": threshold}}},
    }


def build_plan(args, subscribed_users):
    plan_insights = []
    for dashboard_name, name, description, query in INSIGHTS:
        plan_insights.append({"name": name, "description": description, "dashboard": dashboard_name, "query": query, "tags": [INSIGHT_TAG]})
    alert = exception_alert_payload("INSIGHT_ID", subscribed_users, args.exception_threshold)
    alert["insight_name"] = "ChipIn - Exceptions"
    return {
        "dashboards": [dict(d) for d in DASHBOARDS],
        "insights": plan_insights,
        "alerts": [] if args.skip_alerts else [alert],
        "log_alerts": [] if args.skip_alerts else log_alert_payloads(args),
    }


class ProvisionError(Exception):
    pass


class PostHogClient:
    def __init__(self, host, project_id, api_key):
        self.host = host.rstrip("/")
        self.project_id = str(project_id)
        self.api_key = api_key

    def _path(self, resource, item_id=None):
        path = "/api/projects/" + self.project_id + "/" + resource + "/"
        if item_id is not None:
            path += str(item_id) + "/"
        return path

    def request(self, method, path, body=None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(self.host + path, data=data, method=method)
        req.add_header("Authorization", "Bearer " + self.api_key)
        req.add_header("Content-Type", "application/json")
        req.add_header("Accept", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw.strip() else None
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:500]
            raise ProvisionError(method + " " + path + " failed with HTTP " + str(e.code) + ": " + detail) from e
        except urllib.error.URLError as e:
            raise ProvisionError(method + " " + path + " failed: " + str(e.reason)) from e

    def list_all(self, resource):
        results = []
        offset = 0
        while True:
            path = self._path(resource) + "?limit=100&offset=" + str(offset)
            payload = self.request("GET", path)
            if isinstance(payload, list):
                return payload
            page = (payload or {}).get("results") or []
            results.extend(page)
            if not page or payload.get("next") is None:
                return results
            offset += len(page)

    def create(self, resource, body):
        return self.request("POST", self._path(resource), body)

    def update(self, resource, item_id, body):
        return self.request("PATCH", self._path(resource, item_id), body)


def find_by_name(items, name):
    for item in items:
        if item.get("name") == name:
            return item
    return None


def normalize_id(value):
    if isinstance(value, dict):
        if value.get("id") is not None:
            return value["id"]
        return value.get("uuid")
    return value


def normalize_ids(values):
    return [normalize_id(v) for v in (values or [])]


def dashboard_ids(insight):
    return normalize_ids(insight.get("dashboards") or [])


def insight_is_ours(existing):
    return INSIGHT_TAG in (existing.get("tags") or []) or MARKER in (existing.get("description") or "")


def refuse_unrelated(resource, existing):
    raise ProvisionError(
        "refusing to hijack unrelated " + resource + " named " + repr(existing.get("name"))
        + ": it is not ChipIn-provisioned. Rename or remove it, then re-run.")


def dashboard_is_ours(client, existing, spec):
    if existing.get("description") == spec["description"] or MARKER in (existing.get("description") or ""):
        return True
    for insight in client.list_all("insights"):
        if insight_is_ours(insight) and existing.get("id") in dashboard_ids(insight):
            return True
    return False


def ensure_dashboard(client, spec, counts):
    existing = find_by_name(client.list_all("dashboards"), spec["name"])
    if existing is None:
        created = client.create("dashboards", dict(spec))
        counts["created"] += 1
        print("dashboard " + spec["name"] + ": id " + str(created.get("id")) + " (created)")
        return created["id"]
    if not dashboard_is_ours(client, existing, spec):
        refuse_unrelated("dashboard", existing)
    if existing.get("description") != spec["description"]:
        client.update("dashboards", existing["id"], dict(spec))
        counts["updated"] += 1
        print("dashboard " + spec["name"] + ": id " + str(existing["id"]) + " (updated)")
    else:
        counts["unchanged"] += 1
        print("dashboard " + spec["name"] + ": id " + str(existing["id"]) + " (unchanged)")
    return existing["id"]


def ensure_insight(client, spec, dashboard_id, counts):
    payload = {"name": spec["name"], "description": spec["description"], "query": spec["query"], "dashboards": [dashboard_id], "tags": [INSIGHT_TAG]}
    existing = find_by_name(client.list_all("insights"), spec["name"])
    if existing is None:
        created = client.create("insights", payload)
        counts["created"] += 1
        print("insight " + spec["name"] + ": id " + str(created.get("id")) + " (created)")
        return created["id"]
    if not insight_is_ours(existing):
        refuse_unrelated("insight", existing)
    if (existing.get("description") != spec["description"] or existing.get("query") != spec["query"]
            or dashboard_ids(existing) != [dashboard_id]
            or list(existing.get("tags") or []) != [INSIGHT_TAG]):
        client.update("insights", existing["id"], payload)
        counts["updated"] += 1
        print("insight " + spec["name"] + ": id " + str(existing["id"]) + " (updated)")
    else:
        counts["unchanged"] += 1
        print("insight " + spec["name"] + ": id " + str(existing["id"]) + " (unchanged)")
    return existing["id"]


def normalize_bounds(bounds):
    if not bounds:
        return bounds
    return {k: v for k, v in bounds.items() if v is not None}


def alert_differs(existing, payload):
    threshold = existing.get("threshold") or {}
    configuration = threshold.get("configuration") or {}
    existing_bounds = normalize_bounds(configuration.get("bounds"))
    config = existing.get("config") or {}
    condition = existing.get("condition") or {}
    return (
        normalize_id(existing.get("insight")) != payload["insight"]
        or bool(existing.get("enabled")) != payload["enabled"]
        or normalize_ids(existing.get("subscribed_users")) != payload["subscribed_users"]
        or existing.get("calculation_interval") != payload["calculation_interval"]
        or condition.get("type") != payload["condition"]["type"]
        or config.get("type") != payload["config"]["type"]
        or config.get("series_index") != payload["config"]["series_index"]
        or configuration.get("type") != payload["threshold"]["configuration"]["type"]
        or existing_bounds != payload["threshold"]["configuration"]["bounds"]
    )


def ensure_alert(client, payload, counts):
    existing = find_by_name(client.list_all("alerts"), payload["name"])
    if existing is None:
        created = client.create("alerts", payload)
        counts["created"] += 1
        print("alert " + payload["name"] + ": id " + str(created.get("id")) + " (created)")
        return
    if alert_differs(existing, payload):
        client.update("alerts", existing["id"], payload)
        counts["updated"] += 1
        print("alert " + payload["name"] + ": id " + str(existing["id"]) + " (updated)")
    else:
        counts["unchanged"] += 1
        print("alert " + payload["name"] + ": id " + str(existing["id"]) + " (unchanged)")


def normalize_filter_node(node):
    if not isinstance(node, dict):
        return node
    if "key" in node:
        value = node.get("value")
        if isinstance(value, list) and len(value) == 1:
            value = value[0]
        return {"key": node.get("key"), "operator": node.get("operator"), "type": node.get("type"), "value": value}
    values = []
    for item in node.get("values") or []:
        if isinstance(item, list):
            values.append({"type": "AND", "values": [normalize_filter_node(child) for child in item]})
        else:
            values.append(normalize_filter_node(item))
    return {"type": node.get("type"), "values": values}


def normalize_filter_group(group):
    if not group:
        return group
    return normalize_filter_node(group)


def normalize_log_filters(filters):
    filters = filters or {}
    return {
        "serviceNames": filters.get("serviceNames"),
        "severityLevels": filters.get("severityLevels"),
        "filterGroup": normalize_filter_group(filters.get("filterGroup")),
    }


def log_alert_differs(existing, payload):
    numbered = {"threshold_count": 100, "window_minutes": 5, "evaluation_periods": 1,
                "datapoints_to_alarm": 1, "cooldown_minutes": 0}
    if bool(existing.get("enabled", True)) != payload["enabled"]:
        return True
    if existing.get("threshold_operator", "above") != payload["threshold_operator"]:
        return True
    if normalize_log_filters(existing.get("filters")) != normalize_log_filters(payload["filters"]):
        return True
    return any(existing.get(key, default) != payload[key] for key, default in numbered.items())


def ensure_log_alert(client, payload, counts):
    existing = find_by_name(client.list_all("logs/alerts"), payload["name"])
    if existing is None:
        created = client.create("logs/alerts", payload)
        counts["created"] += 1
        print("log alert " + payload["name"] + ": id " + str(created.get("id")) + " (created)")
        return
    if log_alert_differs(existing, payload):
        client.update("logs/alerts", existing["id"], payload)
        counts["updated"] += 1
        print("log alert " + payload["name"] + ": id " + str(existing["id"]) + " (updated)")
    else:
        counts["unchanged"] += 1
        print("log alert " + payload["name"] + ": id " + str(existing["id"]) + " (unchanged)")


def parse_user_ids(raw):
    ids = []
    for part in (raw or "").split(","):
        part = part.strip()
        if part:
            ids.append(int(part))
    return ids


def summary(label, counts):
    print(label + ": created " + str(counts["created"]) + ", updated " + str(counts["updated"]) + ", unchanged " + str(counts["unchanged"]))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Provision ChipIn PostHog dashboards, insights, exception alert and logs alerts (dry run unless --apply).")
    parser.add_argument("--host", default=os.environ.get("POSTHOG_API_HOST", "https://us.posthog.com"), help="PostHog app host, e.g. https://us.posthog.com or https://eu.posthog.com")
    parser.add_argument("--project-id", default=os.environ.get("POSTHOG_PROJECT_ID", ""), help="PostHog project id (or POSTHOG_PROJECT_ID)")
    parser.add_argument("--api-key", default=os.environ.get("POSTHOG_PERSONAL_API_KEY", ""), help="personal API key (or POSTHOG_PERSONAL_API_KEY); never logged")
    parser.add_argument("--alert-user-ids", default=os.environ.get("POSTHOG_ALERT_USER_IDS", ""), help="comma-separated PostHog user ids subscribed to the exception alert (or POSTHOG_ALERT_USER_IDS)")
    parser.add_argument("--apply", action="store_true", help="write to PostHog; without it the script only prints the plan")
    parser.add_argument("--dry-run", action="store_true", help="print the plan as JSON and make no requests (this is the default)")
    parser.add_argument("--skip-alerts", action="store_true", help="provision dashboards and insights only")
    parser.add_argument("--exception-threshold", type=int, default=10, help="daily $exception count that fires the exception spike alert (default 10)")
    parser.add_argument("--api-5xx-count", type=int, default=10, help="chipin-api logs with status >= 500 per window that fire the 5xx logs alert (default 10)")
    parser.add_argument("--latency-ms-threshold", type=int, default=2000, help="duration_ms above which log entries count toward the latency logs alert (default 2000)")
    parser.add_argument("--latency-count", type=int, default=5, help="over-threshold latency log entries per window that fire the latency logs alert (default 5)")
    parser.add_argument("--worker-error-count", type=int, default=3, help="worker_error log entries per window that fire the worker logs alert (default 3)")
    parser.add_argument("--window-minutes", type=int, default=15, choices=[5, 10, 15, 30, 60], help="logs alert evaluation window in minutes (default 15)")
    args = parser.parse_args(argv)

    if args.apply and args.dry_run:
        print("error: --apply and --dry-run are mutually exclusive", file=sys.stderr)
        return 2
    try:
        subscribed_users = parse_user_ids(args.alert_user_ids)
    except ValueError:
        print("error: --alert-user-ids must be comma-separated integers", file=sys.stderr)
        return 2
    if not (args.host.startswith("https://") or args.host.startswith("http://")):
        print("error: --host must be an http(s) URL", file=sys.stderr)
        return 2

    if not args.apply:
        print(json.dumps(build_plan(args, subscribed_users), indent=2))
        return 0

    if not args.project_id:
        print("error: --project-id or POSTHOG_PROJECT_ID is required with --apply", file=sys.stderr)
        return 2
    if not args.api_key:
        print("error: --api-key or POSTHOG_PERSONAL_API_KEY is required with --apply", file=sys.stderr)
        return 2

    client = PostHogClient(args.host, args.project_id, args.api_key)
    try:
        dash_counts = {"created": 0, "updated": 0, "unchanged": 0}
        dashboard_ids_by_name = {}
        for spec in DASHBOARDS:
            dashboard_ids_by_name[spec["name"]] = ensure_dashboard(client, spec, dash_counts)
        summary("dashboards", dash_counts)

        insight_counts = {"created": 0, "updated": 0, "unchanged": 0}
        insight_ids_by_name = {}
        for dashboard_name, name, description, query in INSIGHTS:
            spec = {"name": name, "description": description, "query": query}
            insight_ids_by_name[name] = ensure_insight(client, spec, dashboard_ids_by_name[dashboard_name], insight_counts)
        summary("insights", insight_counts)

        if not args.skip_alerts:
            if not subscribed_users:
                print("warning: no --alert-user-ids; the exception spike alert is created disabled with no subscribers. Add recipients in PostHog or re-run with ids. Logs alerts have no subscriber list in their schema; configure their destinations in the UI.", file=sys.stderr)
            alert_counts = {"created": 0, "updated": 0, "unchanged": 0}
            ensure_alert(client, exception_alert_payload(insight_ids_by_name["ChipIn - Exceptions"], subscribed_users, args.exception_threshold), alert_counts)
            summary("alerts", alert_counts)

            log_counts = {"created": 0, "updated": 0, "unchanged": 0}
            for payload in log_alert_payloads(args):
                ensure_log_alert(client, payload, log_counts)
            summary("log alerts", log_counts)
    except ProvisionError as e:
        print("error: " + str(e), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
