// Makes the dev stack's second user a member of a group with Dev User, by
// claiming one of Dev User's placeholders through the group's invite link.
//
// usage: REVIEW_ACCOUNT_CODE=424242 node scripts/dev-friend.mjs <api url> <email> <placeholder name> <api dir>

import { spawnSync } from "node:child_process"

const [apiURL, email, placeholderName, apiDir] = process.argv.slice(2)
const code = process.env.REVIEW_ACCOUNT_CODE

if (!apiDir || !code) {
  console.error(
    "usage: REVIEW_ACCOUNT_CODE=424242 node scripts/dev-friend.mjs <api url> <email> <placeholder name> <api dir>"
  )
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
  const start = await request("/v1/auth/email/start", {
    method: "POST",
    body: { email },
  })
  if (!start.ok) {
    throw new Error(`start email sign-in: ${start.status} ${await start.text()}`)
  }
  const response = await request("/v1/auth/email/verify", {
    method: "POST",
    body: { email, code },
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
  const result = spawnSync("go", ["run", "./cmd/review-account", "seed"], { cwd: apiDir, stdio: "inherit" })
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

const placeholders = new Map()
for (const group of devGroups) {
  for (const member of group.members) {
    if (!member.is_placeholder || member.name !== placeholderName) {
      continue
    }
    const entry = placeholders.get(member.id) ?? { member, groups: [] }
    entry.groups.push(group)
    placeholders.set(member.id, entry)
  }
}
if (placeholders.size === 0) {
  throw new Error(`no group of Dev User's has the placeholder ${placeholderName}`)
}
const mostSharedPlaceholder = [...placeholders.values()].reduce((most, candidate) =>
  candidate.groups.length > most.groups.length ? candidate : most,
)
const target = mostSharedPlaceholder.groups[0]
const placeholder = mostSharedPlaceholder.member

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
