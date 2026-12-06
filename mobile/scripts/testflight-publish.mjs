#!/usr/bin/env node

// EAS uploads the build to TestFlight but adds it to no external group and does
// not submit it for Beta App Review.

import { createPrivateKey, sign } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const API_URL = "https://api.appstoreconnect.apple.com/v1"
const POLL_INTERVAL_MS = 30_000
const POLL_LIMIT_MS = 60 * 60 * 1000
const TOKEN_LIFETIME_S = 20 * 60

const log = (message) => console.error(`testflight-publish: ${message}`)

const fail = (message) => {
  log(message)
  process.exit(1)
}

const readSetting = (name) => {
  const value = process.env[name]?.trim() ?? ""
  return value === "" ? fail(`${name} is missing`) : value
}

const readAppId = () => {
  const path = fileURLToPath(new URL("../eas.json", import.meta.url))
  let easJson
  try {
    easJson = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    fail(`cannot read ${path}: ${error.message}`)
  }
  const appId = easJson.submit?.production?.ios?.ascAppId
  return typeof appId === "string" && appId.trim() !== ""
    ? appId.trim()
    : fail("mobile/eas.json has no submit.production.ios.ascAppId")
}

const readBuildNumber = () => {
  const chosen = process.env.IOS_BUILD_NUMBER?.trim() ?? ""
  if (chosen !== "") {
    return chosen
  }
  const path = process.env.EAS_BUILD_JSON?.trim() ?? ""
  if (path === "") {
    fail(
      "IOS_BUILD_NUMBER and EAS_BUILD_JSON are both unset: one must name the iOS build"
    )
  }
  let builds
  try {
    builds = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    fail(`cannot read ${path}: ${error.message}`)
  }
  const ios = Array.isArray(builds)
    ? builds.find((build) => build.platform === "IOS" && build.appBuildVersion)
    : undefined
  return (
    ios?.appBuildVersion ??
    fail(`${path} has no iOS build number: set IOS_BUILD_NUMBER`)
  )
}

const readKey = () => {
  try {
    return createPrivateKey(readSetting("ASC_API_KEY_P8"))
  } catch {
    return fail("ASC_API_KEY_P8 is not the .p8 key from App Store Connect")
  }
}

const base64Url = (value) => Buffer.from(value).toString("base64url")

const signToken = ({ keyId, issuerId, key, issuedAt }) => {
  const header = base64Url(
    JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" })
  )
  const payload = base64Url(
    JSON.stringify({
      iss: issuerId,
      iat: issuedAt,
      exp: issuedAt + TOKEN_LIFETIME_S,
      aud: "appstoreconnect-v1",
    })
  )
  const input = `${header}.${payload}`
  // Apple wants the ES256 signature as raw r||s, which is not DER.
  const signature = sign("sha256", Buffer.from(input), {
    key,
    dsaEncoding: "ieee-p1363",
  })
  return `${input}.${base64Url(signature)}`
}

const keyId = readSetting("ASC_KEY_ID")
const issuerId = readSetting("ASC_ISSUER_ID")
const key = readKey()
const appId = readAppId()
const buildNumber = readBuildNumber()
const groupName = readSetting("TESTFLIGHT_GROUP")

// Apple caps a token at 20 minutes; the wait can be longer.
const request = async (method, path, body) => {
  const token = signToken({
    keyId,
    issuerId,
    key,
    issuedAt: Math.floor(Date.now() / 1000),
  })
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    const details = (problem?.errors ?? []).map((error) => error.detail)
    fail(`${method} ${path} answered ${response.status} ${details.join("; ")}`)
  }
  return response.status === 204 ? null : response.json()
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const waitForBuild = async () => {
  const query = `filter[app]=${appId}&filter[version]=${buildNumber}&filter[preReleaseVersion.platform]=IOS`
  const deadline = Date.now() + POLL_LIMIT_MS
  while (Date.now() < deadline) {
    // A missing build is not an error: Apple lists it after the upload ends.
    const { data } = await request("GET", `/builds?${query}`)
    const build = data?.[0]
    const state = build?.attributes.processingState
    if (state === "VALID") {
      log(`build ${buildNumber} is ${state}`)
      return build
    }
    if (state === "FAILED" || state === "INVALID") {
      fail(`build ${buildNumber} is ${state}`)
    }
    log(
      `build ${buildNumber} is ${state ?? "not in App Store Connect yet"}, waiting`
    )
    await sleep(POLL_INTERVAL_MS)
  }
  return fail(`build ${buildNumber} did not finish processing in 60 minutes`)
}

const findGroup = async () => {
  const query = [
    `filter[app]=${appId}`,
    `filter[name]=${encodeURIComponent(groupName)}`,
    "filter[isInternalGroup]=false",
  ].join("&")
  const { data } = await request("GET", `/betaGroups?${query}`)
  const group = data?.find(
    (candidate) => candidate.attributes.name === groupName
  )
  return (
    group ??
    fail(`App Store Connect has no TestFlight group named ${groupName}`)
  )
}

const group = await findGroup()
const build = await waitForBuild()

await request("POST", `/betaGroups/${group.id}/relationships/builds`, {
  data: [{ type: "builds", id: build.id }],
})
log(`added build ${buildNumber} to the group ${groupName}`)

const { data: submissions } = await request(
  "GET",
  `/betaAppReviewSubmissions?filter[build]=${build.id}`
)
const submitted = submissions?.[0]
if (submitted === undefined) {
  await request("POST", "/betaAppReviewSubmissions", {
    data: {
      type: "betaAppReviewSubmissions",
      relationships: { build: { data: { type: "builds", id: build.id } } },
    },
  })
  log(`submitted build ${buildNumber} for Beta App Review`)
} else {
  log(
    `build ${buildNumber} is already submitted (${submitted.attributes.betaReviewState})`
  )
}
