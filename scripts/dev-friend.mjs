// Makes the dev stack's second user a member of a group with Dev User, by
// claiming one of Dev User's placeholders through the group's invite link.
//
// usage: node scripts/dev-friend.mjs <api url> <email> <password> <placeholder name> <api dir> <seed command...>

import { spawnSync } from "node:child_process"

const [apiURL, email, password, placeholderName, apiDir, ...seedCommand] = process.argv.slice(2)

if (seedCommand.length === 0) {
  console.error("usage: dev-friend.mjs <api url> <email> <password> <placeholder name> <api dir> <seed command...>")
  process.exit(1)
}

/**
 * @param {string} path
 * @param {{ method?: string, token?: string, body?: unknown }} [options]
 */
const request = async (path, { method = "GET", token, body } = {}) => {
  const headers = { Accept: "application/json" }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json"
  }

  return fetch(`${apiURL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

/** @param {Response} response */
const expectOK = async (response, what) => {
  if (!response.ok) {
    throw new Error(`${what}: ${response.status} ${await response.text()}`)
  }

  return response.json()
}

/** @returns {Promise<string | null>} */
const signIn = async () => {
  const response = await request("/v1/auth/review/session", {
    method: "POST",
    body: { email, password },
  })
  if (response.status === 401) {
    return null
  }
  const body = await expectOK(response, "sign in the second user")

  return body.session_token
}

/** @returns {Promise<string>} */
const signInOrCreate = async () => {
  const token = await signIn()
  if (token !== null) {
    return token
  }

  console.log(`creating ${email}`)
  const [command, ...args] = seedCommand
  const result = spawnSync(command, args, { cwd: apiDir, stdio: "inherit" })
  if (result.status !== 0) {
    throw new Error(`creating ${email} failed`)
  }

  const created = await signIn()
  if (created === null) {
    throw new Error(`${email} could not sign in after it was created`)
  }

  return created
}

const token = await signInOrCreate()

const devGroups = (await expectOK(await request("/v1/groups"), "list Dev User's groups")).groups
const friendGroups = (await expectOK(await request("/v1/groups", { token }), "list the second user's groups")).groups
const friendGroupIDs = new Set(friendGroups.map((group) => group.id))

const shared = devGroups.find((group) => friendGroupIDs.has(group.id))
if (shared) {
  console.log(`${email} already shares ${shared.name} with Dev User`)
  process.exit(0)
}

const target = devGroups.find((group) =>
  group.members.some((member) => member.is_placeholder && member.name === placeholderName),
)
if (!target) {
  throw new Error(`no group of Dev User's has the placeholder ${placeholderName}`)
}
const placeholder = target.members.find((member) => member.name === placeholderName)

const detail = await expectOK(await request(`/v1/groups/${target.id}`), `read ${target.name}`)
const inviteToken = detail.invite_url.split("/").pop()

await expectOK(
  await request(`/v1/invites/${inviteToken}/accept`, {
    method: "POST",
    token,
    body: { claim_person_id: placeholder.id },
  }),
  `join ${target.name} as ${placeholderName}`,
)
console.log(`${email} joined ${target.name} and is now ${placeholderName} in every group`)
