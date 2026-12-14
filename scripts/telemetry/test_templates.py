
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

TELEMETRY_VARS = [
    "TELEMETRY_PROVIDER=",
    "TELEMETRY_EVENTS=",
    "TELEMETRY_ERRORS=",
    "TELEMETRY_LOGS=",
    "TELEMETRY_REPLAY_RATE=",
    "TELEMETRY_ENVIRONMENT=",
    "TELEMETRY_RELEASE=",
    "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=",
    "OTEL_EXPORTER_OTLP_LOGS_HEADERS=",
    "POSTHOG_PROJECT_TOKEN=",
    "POSTHOG_HOST=",
    "OTEL_ENABLED=",
]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class TemplateTest(unittest.TestCase):
    def test_self_hosted_api_template(self):
        text = read("deploy/.env.api.example")
        for var in TELEMETRY_VARS:
            self.assertIn(var, text, var)
        self.assertIn("TELEMETRY_PROVIDER=" + chr(10), text)
        self.assertIn("TELEMETRY_REPLAY_RATE=0", text)
        self.assertIn("TELEMETRY_LOGS=false", text)
        self.assertIn("https://us.i.posthog.com", text)
        self.assertIn("us.i.posthog.com/i/v1/logs", text)

    def test_production_api_template(self):
        text = read("deploy/production/.env.api.example")
        for var in TELEMETRY_VARS:
            self.assertIn(var, text, var)
        self.assertIn("TELEMETRY_ENVIRONMENT=production", text)
        self.assertIn("us.i.posthog.com/i/v1/logs", text)

    def test_production_compose_release_from_chipin_sha(self):
        text = read("deploy/production/docker-compose.yml")
        self.assertIn("TELEMETRY_RELEASE: $", text)
        self.assertIn("CHIPIN_SHA", text)

if __name__ == "__main__":
    unittest.main()
