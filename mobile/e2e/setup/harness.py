import datetime
import json
import os
import subprocess
import sys
import urllib.request
from dataclasses import dataclass
from typing import Dict, List, Mapping, Optional, TypedDict

API_URL = os.environ["E2E_API_URL"]
AUTH_SECRET = os.environ["E2E_AUTH_SECRET"]
SECOND_EMAIL = "mia@example.com"
SECOND_NAME = "Mia Park"


class Person(TypedDict):
    id: str
    name: str
    email: Optional[str]


class Group(TypedDict):
    id: str
    name: str
    invite_url: str
    members: List[Person]


class Expense(TypedDict):
    id: str


@dataclass(frozen=True)
class Share:
    person_id: str
    paid_minor: int
    owed_minor: int


@dataclass(frozen=True)
class Client:
    user_id: str
    headers: Mapping[str, str]

    def _call(self, method: str, path: str, body: object = None) -> object:
        call = urllib.request.Request(
            f"{API_URL}{path}",
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", **self.headers},
            method=method,
        )
        with urllib.request.urlopen(call, timeout=15) as response:
            raw = response.read()
        return json.loads(raw) if raw else None

    def friends(self) -> List[Person]:
        return self._call("GET", "/v1/friends")["friends"]

    def remove_friend(self, person_id: str) -> None:
        self._call("DELETE", f"/v1/friends/{person_id}")

    def group(self, name: str) -> Group:
        groups: List[Group] = self._call("GET", "/v1/groups")["groups"]
        return next(group for group in groups if group["name"] == name)

    def create_group(self, name: str, kind: str, placeholders: List[str]) -> Group:
        return self._call(
            "POST",
            "/v1/groups",
            {
                "name": name,
                "kind": kind,
                "default_currency": "USD",
                "members": [{"name": placeholder} for placeholder in placeholders],
            },
        )

    def add_member(self, group_id: str, person_id: str) -> None:
        self._call("POST", f"/v1/groups/{group_id}/members", {"person_id": person_id})

    def add_expense(
        self,
        group_id: str,
        description: str,
        shares: List[Share],
        days_ago: int = 0,
    ) -> Expense:
        today = datetime.datetime.now(datetime.timezone.utc).date()
        return self._call(
            "POST",
            "/v1/expenses",
            {
                "group_id": group_id,
                "description": description,
                "category": "general",
                "currency": "USD",
                "total_minor": sum(share.owed_minor for share in shares),
                "date": (today - datetime.timedelta(days=days_ago)).isoformat(),
                "payers": [
                    {"person_id": share.person_id, "paid_minor": share.paid_minor}
                    for share in shares
                    if share.paid_minor > 0
                ],
                "split": {
                    "method": "exact",
                    "participants": [
                        {"person_id": share.person_id, "value": str(share.owed_minor)}
                        for share in shares
                    ],
                },
            },
        )

    def comment(self, expense_id: str, body: str) -> None:
        self._call("POST", f"/v1/expenses/{expense_id}/comments", {"body": body})


def dev() -> Client:
    me: Person = Client("", {})._call("GET", "/v1/me")
    return Client(me["id"], {})


def second_person() -> Client:
    session: Dict[str, str] = Client("", {"X-Test-Auth-Secret": AUTH_SECRET})._call(
        "POST", "/test/auth/session", {"email": SECOND_EMAIL, "name": SECOND_NAME}
    )
    return Client(
        session["user_id"], {"Authorization": f"Bearer {session['session_token']}"}
    )


def invite_token(group: Group) -> str:
    return group["invite_url"].rsplit("/", 1)[-1]


def write_env(values: Dict[str, str]) -> None:
    path = os.path.join(os.environ["E2E_MOBILE_FLOW_DIR"], "setup.env")
    with open(path, "w", encoding="utf-8") as out:
        out.writelines(f"{key}={value}\n" for key, value in values.items())


def reseed_needs_onboarding() -> int:
    if "E2E_DATABASE_URL" not in os.environ:
        print("E2E_DATABASE_URL is not set; run the flows through e2e/run.sh", file=sys.stderr)
        return 1
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    reset = os.path.join(root_dir, "e2e", "reset.sh")
    print("resetting the data with -needs-onboarding", flush=True)
    result = subprocess.run([reset, "-needs-onboarding"], check=False, env=os.environ)
    if result.returncode != 0:
        print(f"e2e/reset.sh -needs-onboarding exited {result.returncode}", file=sys.stderr)
        return result.returncode
    with urllib.request.urlopen(f"{API_URL}/v1/me", timeout=15) as response:
        me = json.load(response)
    if me.get("needs_onboarding") is not True:
        print("the dev person is still complete after the flagged reset", file=sys.stderr)
        return 1
    print(f"ready: {me.get('email')} has not finished onboarding", flush=True)
    return 0
