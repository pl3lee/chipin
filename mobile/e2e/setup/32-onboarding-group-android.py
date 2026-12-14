"""Leaves the dev person unfinished, so the app shows its first-run flow.

The seed completes the local bypass person on every other run, so the flag is
the only way for a flow to start from a person who has never seen the flow.
A later plain reset puts the person back, whatever order the files run in.
"""

import sys

from harness import reseed_needs_onboarding

if __name__ == "__main__":
    sys.exit(reseed_needs_onboarding())
