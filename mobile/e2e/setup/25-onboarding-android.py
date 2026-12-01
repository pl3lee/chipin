"""Leaves the dev person unfinished, so the app shows its first-run flow.

The seed completes the local bypass person on every other run, so the flag is
the only way for a flow to start from a person who has never seen the flow.
A later plain reset puts the person back, whatever order the files run in.
"""

import json
import os
import subprocess
import sys
import urllib.request

API_URL = os.environ["E2E_API_URL"]
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
RESET = os.path.join(ROOT_DIR, "e2e", "reset.sh")


def main() -> int:
    if "E2E_DATABASE_URL" not in os.environ:
        print("E2E_DATABASE_URL is not set; run the flows through e2e/run.sh", file=sys.stderr)
        return 1

    print("resetting the data with -needs-onboarding", flush=True)
    reset = subprocess.run([RESET, "-needs-onboarding"], check=False, env=os.environ)
    if reset.returncode != 0:
        print(f"e2e/reset.sh -needs-onboarding exited {reset.returncode}", file=sys.stderr)
        return reset.returncode

    with urllib.request.urlopen(f"{API_URL}/v1/me", timeout=15) as response:
        me = json.load(response)
    if me.get("needs_onboarding") is not True:
        print("the dev person is still complete after the flagged reset", file=sys.stderr)
        return 1

    print(f"ready: {me.get('email')} has not finished onboarding", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
