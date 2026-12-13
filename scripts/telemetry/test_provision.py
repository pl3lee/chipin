
import copy
import io
import json
import sys
import threading
import unittest
import urllib.parse
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import provision_posthog as prov

DEAD_EVENTS = {"api_failed", "slow_request", "upload_failed", "network_failed", "auth_failed", "unexpected_error"}


def collect_events(node, found=None):
    if found is None:
        found = set()
    if isinstance(node, dict):
        if node.get("kind") == "EventsNode" and node.get("event"):
            found.add(node["event"])
        if node.get("type") == "events" and node.get("id"):
            found.add(node["id"])
        for value in node.values():
            collect_events(value, found)
    elif isinstance(node, list):
        for value in node:
            collect_events(value, found)
    return found


def collect_event_nodes(node, found=None):
    if found is None:
        found = []
    if isinstance(node, dict):
        if node.get("kind") == "EventsNode":
            found.append(node)
        for value in node.values():
            collect_event_nodes(value, found)
    elif isinstance(node, list):
        for value in node:
            collect_event_nodes(value, found)
    return found


class MockPostHog:
    def __init__(self):
        self.dashboards = []
        self.insights = []
        self.alerts = []
        self.log_alerts = []
        self.requests = []
        self.next_id = 100

    def _new_id(self):
        self.next_id += 1
        return self.next_id

    def handle(self, method, path, body):
        parts = [p for p in urllib.parse.urlparse(path).path.split("/") if p]
        rest = parts[3:]
        if rest and rest[0] == "logs":
            resource = "/".join(rest[:2])
            item_id = rest[2] if len(rest) > 2 else None
        elif rest:
            resource = rest[0]
            item_id = rest[1] if len(rest) > 1 else None
        else:
            return 404, {"detail": "not found"}
        store = {"dashboards": self.dashboards, "insights": self.insights,
                 "alerts": self.alerts, "logs/alerts": self.log_alerts}.get(resource)
        if store is None:
            return 404, {"detail": "not found"}
        if method == "GET" and item_id is None:
            return 200, {"count": len(store), "next": None, "previous": None, "results": copy.deepcopy(store)}
        if method == "POST" and item_id is None:
            obj = copy.deepcopy(body or {})
            obj["id"] = self._new_id()
            if resource == "insights":
                obj.setdefault("dashboards", [])
            store.append(obj)
            return 201, copy.deepcopy(obj)
        for obj in store:
            if item_id is not None and str(obj["id"]) == item_id:
                if method == "GET":
                    return 200, copy.deepcopy(obj)
                if method == "PATCH":
                    obj.update(copy.deepcopy(body or {}))
                    return 200, copy.deepcopy(obj)
        return 404, {"detail": "not found"}


def make_handler(mock):
    class Handler(BaseHTTPRequestHandler):
        def _dispatch(self, method):
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b""
            body = json.loads(raw.decode("utf-8")) if raw else None
            mock.requests.append((method, self.path, body, self.headers.get("Authorization")))
            status, payload = mock.handle(method, self.path, body)
            data = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            self._dispatch("GET")

        def do_POST(self):
            self._dispatch("POST")

        def do_PATCH(self):
            self._dispatch("PATCH")

        def log_message(self, *args):
            pass

    return Handler


class ProvisionTest(unittest.TestCase):
    def setUp(self):
        self.mock = MockPostHog()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.mock))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.host = "http://127.0.0.1:%d" % self.server.server_address[1]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def run_provision(self, *extra):
        argv = ["--host", self.host, "--project-id", "42", "--api-key", "phx_test_secret", "--apply", "--alert-user-ids", "7,8"] + list(extra)
        out = io.StringIO()
        with redirect_stdout(out), redirect_stderr(io.StringIO()):
            code = prov.main(argv)
        return code, out.getvalue()

    def test_apply_creates_dashboards_insights_alerts(self):
        code, out = self.run_provision()
        self.assertEqual(code, 0, out)
        self.assertEqual([d["name"] for d in self.mock.dashboards],
                         ["ChipIn - Health", "ChipIn - Growth", "ChipIn - UX"])
        self.assertEqual(len(self.mock.insights), 11)
        dash_ids = {d["id"] for d in self.mock.dashboards}
        for insight in self.mock.insights:
            self.assertEqual(insight["dashboards"], [insight["dashboards"][0]])
            self.assertIn(insight["dashboards"][0], dash_ids)
            self.assertTrue(collect_events(insight["query"]), insight)
            self.assertFalse(collect_events(insight["query"]) & DEAD_EVENTS, insight)
            for node in collect_event_nodes(insight["query"]):
                self.assertIn({"key": "application", "operator": "exact", "type": "event", "value": ["chipin"]}, node.get("properties") or [])
        names = {i["name"] for i in self.mock.insights}
        for expected in ("ChipIn - Exceptions", "ChipIn - Sign-ups", "ChipIn - Active people",
                         "ChipIn - Signup to first expense", "ChipIn - Retention",
                         "ChipIn - Expenses", "ChipIn - Onboarding completed",
                         "ChipIn - Submission failures"):
            self.assertIn(expected, names)
        by_name = {i["name"]: i for i in self.mock.insights}
        self.assertEqual(by_name["ChipIn - Signup to first expense"]["query"]["source"]["kind"], "FunnelsQuery")
        self.assertEqual(by_name["ChipIn - Retention"]["query"]["source"]["kind"], "RetentionQuery")
        retention = by_name["ChipIn - Retention"]["query"]["source"]
        self.assertNotIn("targetEntity", retention)
        retention_filter = retention["retentionFilter"]
        self.assertEqual(retention_filter["period"], "Week")
        self.assertEqual(retention_filter["targetEntity"]["id"], "signed_up")
        self.assertEqual(retention_filter["targetEntity"]["type"], "events")
        self.assertEqual(retention_filter["returningEntity"]["id"], "expense_added")
        for entity in (retention_filter["targetEntity"], retention_filter["returningEntity"]):
            self.assertIn({"key": "application", "operator": "exact", "type": "event", "value": ["chipin"]}, entity.get("properties") or [])
        for copy_item in list(self.mock.dashboards) + list(self.mock.insights):
            self.assertNotIn("provision_posthog.py", copy_item.get("description") or "")
            self.assertNotIn("Created by", copy_item.get("description") or "")
        for insight in self.mock.insights:
            self.assertIn("chipin-provisioned", insight.get("tags") or [])
        self.assertEqual({a["name"] for a in self.mock.alerts}, {"ChipIn alert - exception spike"})
        alert = self.mock.alerts[0]
        self.assertEqual(alert["insight"], by_name["ChipIn - Exceptions"]["id"])
        self.assertEqual(alert["subscribed_users"], [7, 8])
        self.assertEqual(alert["config"]["type"], "TrendsAlertConfig")
        log_names = {a["name"] for a in self.mock.log_alerts}
        self.assertEqual(log_names, {"ChipIn log alert - API 5xx spike",
                                     "ChipIn log alert - API latency over 2s",
                                     "ChipIn log alert - repeated worker errors"})
        for log_alert in self.mock.log_alerts:
            self.assertEqual(log_alert["filters"]["serviceNames"], ["chipin-api"])
            self.assertEqual(log_alert["threshold_operator"], "above")
        by_log = {a["name"]: a for a in self.mock.log_alerts}
        env_prop = {"key": "deployment.environment.name", "type": "log_resource_attribute", "value": "production", "operator": "exact"}
        def live_props(log_alert):
            group = log_alert["filters"]["filterGroup"]
            self.assertEqual(group["type"], "AND")
            self.assertEqual(len(group["values"]), 1)
            inner = group["values"][0]
            self.assertEqual(inner["type"], "AND")
            self.assertEqual(inner["values"][0], env_prop)
            for prop in inner["values"]:
                self.assertNotIsInstance(prop["value"], list)
            return inner["values"]
        five = by_log["ChipIn log alert - API 5xx spike"]
        self.assertEqual(five["filters"]["severityLevels"], ["error"])
        self.assertEqual(live_props(five)[1], {"key": "status", "type": "log_attribute", "value": 499, "operator": "gt"})
        latency = by_log["ChipIn log alert - API latency over 2s"]
        self.assertEqual(live_props(latency)[1], {"key": "duration_ms", "type": "log_attribute", "value": 2000, "operator": "gt"})
        worker = by_log["ChipIn log alert - repeated worker errors"]
        self.assertEqual(worker["filters"]["severityLevels"], ["warn", "error", "fatal"])
        self.assertEqual(live_props(worker)[1], {"key": "error_class", "type": "log_attribute", "value": "worker_error", "operator": "exact"})
        for method, path, _body, auth in self.mock.requests:
            if method in ("POST", "PATCH"):
                self.assertEqual(auth, "Bearer phx_test_secret")
                self.assertTrue(path.startswith("/api/projects/42/"), path)
                self.assertFalse(path.startswith("/api/projects/42/logs/alerts/") is False and False)
        self.assertIn("created", out)
        self.assertNotIn("phx_test_secret", out)

    def test_rerun_is_idempotent_despite_api_normalization(self):
        code, _ = self.run_provision()
        self.assertEqual(code, 0)
        counts = (len(self.mock.dashboards), len(self.mock.insights),
                  len(self.mock.alerts), len(self.mock.log_alerts))
        alert = self.mock.alerts[0]
        alert["subscribed_users"] = [{"id": 7, "email": "a@example.com"}, {"id": 8}]
        alert["insight"] = {"id": alert["insight"], "name": "ChipIn - Exceptions"}
        alert["threshold"] = {"id": "t-1", "name": None,
                              "configuration": {"type": "absolute", "bounds": {"lower": None, "upper": 10}}}
        alert["config"] = {"type": "TrendsAlertConfig", "series_index": 0, "check_ongoing_interval": None}
        first_insight = self.mock.insights[0]
        first_insight["dashboards"] = [{"id": first_insight["dashboards"][0], "deleted": False}]
        self.mock.log_alerts[0]["filters"]["filterGroup"]["values"][0]["values"][1]["value"] = [499]
        self.mock.requests.clear()
        code, out = self.run_provision()
        self.assertEqual(code, 0, out)
        self.assertEqual(counts, (len(self.mock.dashboards), len(self.mock.insights),
                                  len(self.mock.alerts), len(self.mock.log_alerts)))
        writes = [r for r in self.mock.requests if r[0] in ("POST", "PATCH")]
        self.assertEqual(writes, [], writes)
        self.assertIn("unchanged", out)
        self.mock.insights[0]["description"] = "tampered"
        self.mock.requests.clear()
        code, out = self.run_provision()
        self.assertEqual(code, 0, out)
        self.assertNotEqual(self.mock.insights[0]["description"], "tampered")
        self.assertTrue(any(r[0] == "PATCH" for r in self.mock.requests))
        self.assertFalse(any(r[0] == "POST" for r in self.mock.requests))

    def test_refuses_to_hijack_unrelated_dashboard(self):
        self.mock.dashboards.append({"id": 999, "name": "ChipIn - Health", "description": "created by someone else"})
        code, out = self.run_provision()
        self.assertNotEqual(code, 0)
        self.assertEqual(self.mock.dashboards[0]["description"], "created by someone else")
        self.assertEqual(self.mock.insights, [])

    def test_refuses_to_hijack_unrelated_insight(self):
        self.mock.insights.append({"id": 888, "name": "ChipIn - Exceptions", "description": "someone else", "query": {"kind": "InsightVizNode"}, "dashboards": []})
        code, out = self.run_provision()
        self.assertNotEqual(code, 0)
        self.assertEqual(len(self.mock.insights), 1)
        self.assertEqual(self.mock.insights[0]["description"], "someone else")

    def test_dry_run_makes_no_requests_and_needs_no_key(self):
        out = io.StringIO()
        with redirect_stdout(out):
            code = prov.main(["--host", self.host, "--project-id", "42", "--dry-run"])
        self.assertEqual(code, 0)
        self.assertEqual(self.mock.requests, [])
        plan = json.loads(out.getvalue())
        self.assertEqual([d["name"] for d in plan["dashboards"]],
                         ["ChipIn - Health", "ChipIn - Growth", "ChipIn - UX"])
        self.assertEqual({a["name"] for a in plan["alerts"]}, {"ChipIn alert - exception spike"})
        self.assertEqual(len(plan["log_alerts"]), 3)
        text = out.getvalue()
        self.assertNotIn("possible new exception", text)
        for dead in DEAD_EVENTS:
            self.assertNotIn(chr(34) + dead + chr(34), text)

    def test_apply_without_api_key_fails(self):
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = prov.main(["--host", self.host, "--project-id", "42", "--apply"])
        self.assertNotEqual(code, 0)
        self.assertEqual(self.mock.dashboards, [])

    def test_default_mode_is_dry_run(self):
        out = io.StringIO()
        with redirect_stdout(out):
            code = prov.main(["--host", self.host, "--project-id", "42"])
        self.assertEqual(code, 0)
        self.assertEqual(self.mock.requests, [])
        json.loads(out.getvalue())


if __name__ == "__main__":
    unittest.main()
