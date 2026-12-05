import json
import os
import urllib.parse
import urllib.request

from harness import write_env

API_URL = os.environ["E2E_API_URL"]
CLIENT_NAME = "Device agent"
DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"
REFRESH_GRANT = "refresh_token"


def post(path: str, body: bytes, content_type: str) -> object:
    request = urllib.request.Request(
        f"{API_URL}{path}",
        data=body,
        headers={"Content-Type": content_type},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.loads(response.read())


# An agent without a browser registers itself, then shows the person a code.
client = post(
    "/oauth2/register",
    json.dumps(
        {"client_name": CLIENT_NAME, "grant_types": [DEVICE_GRANT, REFRESH_GRANT]}
    ).encode(),
    "application/json",
)
device = post(
    "/oauth2/device_authorization",
    urllib.parse.urlencode(
        {"client_id": client["client_id"], "scope": "api.read"}
    ).encode(),
    "application/x-www-form-urlencoded",
)

# The flow types the user code, then redeems the device code as the agent the
# way an agent without a browser does, so both go to the flow.
write_env(
    {
        "USER_CODE": device["user_code"],
        "DEVICE_CODE": device["device_code"],
        "CLIENT_ID": client["client_id"],
    }
)
