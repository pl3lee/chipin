// An agent without a browser polls the token endpoint with the device code the
// person approved. Nothing else creates the connection the Agents list shows,
// so the flow redeems the code here the way the agent would, before the list is
// read again.
var form = [
  "grant_type=" +
    encodeURIComponent("urn:ietf:params:oauth:grant-type:device_code"),
  "device_code=" + encodeURIComponent(DEVICE_CODE),
  "client_id=" + encodeURIComponent(CLIENT_ID),
].join("&")

var response = http.post(API_URL + "/oauth2/token", {
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: form,
})

if (response.status !== 200) {
  throw new Error(
    "Redeeming the device code failed: HTTP " +
      response.status +
      " " +
      response.body
  )
}

var tokens = json(response.body)
if (!tokens.access_token) {
  throw new Error(
    "Redeeming the device code returned no access token: " + response.body
  )
}

output.accessToken = tokens.access_token
output.redeemed = true
