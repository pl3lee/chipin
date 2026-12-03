"""Seeds the state the screen tour needs beyond the App Review ledger.

The tour reads the App Review ledger (`e2e/reset.sh -review`), which holds every
group and expense the screens show. Two screens need state it does not carry: a
group with no expenses (the empty state) and a group whose balance sits in a
second currency (the conversion preview). It also looks up the ids the flows
deep-link to and writes them as KEY=VALUE lines the runner exports into Maestro.
"""

import datetime
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import TypedDict

API_URL = os.environ["E2E_API_URL"]
OUT_DIR = os.environ["E2E_TOUR_OUT"]

SUNSET_GROUP = "Sunset apartment"
SUPPERS_GROUP = "Sunday suppers"
EMPTY_GROUP = "Tour empty"
MIXED_GROUP = "Tour currencies"
MIXED_MEMBER = "Zoe Park"
MIXED_EXPENSE = "Museum tickets"
DETAIL_EXPENSE = "Tasting menu"
FRIEND = "Avery Brooks"


class Person(TypedDict):
    id: str
    name: str


class Group(TypedDict):
    id: str
    name: str
    invite_url: str
    members: list[Person]


class Expense(TypedDict):
    id: str
    description: str
    group_id: str | None
    conversion_id: str | None


class ExpenseList(TypedDict):
    expenses: list[Expense]


class GroupList(TypedDict):
    groups: list[Group]


class ApiError(RuntimeError):
    pass


def call(method: str, path: str, body: object = None) -> object:
    request = urllib.request.Request(
        f"{API_URL}{path}",
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")
        raise ApiError(f"{method} {path}: {error.code} {detail}") from error
    return json.loads(raw) if raw else None


def groups_by_name() -> dict[str, Group]:
    return {group["name"]: group for group in call("GET", "/v1/groups")["groups"]}


def seed_empty_group(known: dict[str, Group]) -> Group:
    if EMPTY_GROUP in known:
        return known[EMPTY_GROUP]
    return call(
        "POST",
        "/v1/groups",
        {
            "name": EMPTY_GROUP,
            "kind": "other",
            "default_currency": "USD",
            "members": [],
        },
    )


def seed_mixed_group(known: dict[str, Group], me_id: str) -> Group:
    group = known.get(MIXED_GROUP)
    if group is None:
        group = call(
            "POST",
            "/v1/groups",
            {
                "name": MIXED_GROUP,
                "kind": "trip",
                "default_currency": "USD",
                "members": [{"name": MIXED_MEMBER}],
            },
        )
    member = next(person for person in group["members"] if person["name"] == MIXED_MEMBER)
    today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    call(
        "POST",
        "/v1/expenses",
        {
            "group_id": group["id"],
            "description": MIXED_EXPENSE,
            "category": "activities",
            "currency": "EUR",
            "total_minor": 4000,
            "date": today,
            "payers": [{"person_id": me_id, "paid_minor": 4000}],
            "split": {
                "method": "equal",
                "participants": [{"person_id": me_id}, {"person_id": member["id"]}],
            },
        },
    )
    return group


def find_expense(query: str) -> Expense:
    path = f"/v1/expenses?q={urllib.parse.quote(query)}&limit=20"
    for expense in call("GET", path)["expenses"]:
        if expense["description"] == query and expense.get("conversion_id") is None:
            return expense
    raise ApiError(f"the review ledger has no expense named {query}")


def find_conversions() -> list[Expense]:
    """The ledger's one group conversion and its one direct conversion."""
    rows = [
        row
        for row in call("GET", "/v1/expenses?kind=conversion&limit=50")["expenses"]
        if row.get("conversion_id")
    ]
    group = next((row for row in rows if row.get("group_id")), None)
    direct = next((row for row in rows if not row.get("group_id")), None)
    if group is None or direct is None:
        raise ApiError("the review ledger needs a group and a direct conversion")
    return [group, direct]


def main() -> int:
    me = call("GET", "/v1/me")
    known = groups_by_name()
    sunset = known[SUNSET_GROUP]
    suppers = known[SUPPERS_GROUP]

    empty = seed_empty_group(known)
    mixed = seed_mixed_group(known, me["id"])
    detail = find_expense(DETAIL_EXPENSE)
    group_conversion, direct_conversion = find_conversions()
    friend = next(person for person in sunset["members"] if person["name"] == FRIEND)

    values = {
        "GROUP_SUNSET": sunset["id"],
        "GROUP_EMPTY": empty["id"],
        "GROUP_MIXED": mixed["id"],
        "EXPENSE_DETAIL": detail["id"],
        "PERSON_AVERY": friend["id"],
        "CONVERSION_ID": group_conversion["conversion_id"],
        "CONVERSION_EXPENSE_ID": direct_conversion["id"],
        "INVITE_TOKEN": suppers["invite_url"].rsplit("/", 1)[-1],
    }
    with open(os.path.join(OUT_DIR, "seed.env"), "w", encoding="utf-8") as out:
        out.writelines(f"{key}={value}\n" for key, value in values.items())

    print(
        f"seeded {EMPTY_GROUP} and {MIXED_GROUP}; "
        f"{len(values)} ids ready for the flows",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
