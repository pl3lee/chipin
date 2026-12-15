var response = http.get(API_URL + "/v1/groups?include_archived=true")

if (response.status !== 200) {
  throw new Error(
    "Listing groups failed: HTTP " + response.status + " " + response.body
  )
}

var groups = json(response.body).groups || []
output.groupAbsent = !groups.some(function (group) {
  return group.name === NAME
})
