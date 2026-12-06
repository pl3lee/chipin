#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const PLATFORMS = ["all", "ios", "android"]
const PROFILES = ["preview", "production"]
const TAG_PREFIX = "mobile-v"
const MAIN_REF = "refs/remotes/origin/main"

const appDir = fileURLToPath(new URL("../", import.meta.url))
const repoDir = fileURLToPath(new URL("../../", import.meta.url))

const fail = (message) => {
  console.error(`mobile-release: ${message}`)
  process.exit(1)
}

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    return fail(`cannot read ${path}: ${error.message}`)
  }
}

const readChoice = (label, value, choices) => {
  if (typeof value === "string" && choices.includes(value)) {
    return value
  }

  return fail(
    `${label} must be one of ${choices.join(", ")}, not ${JSON.stringify(value ?? "")}`
  )
}

const readFlag = (label, value) => {
  if (value === undefined || value === "" || value === "false") {
    return "false"
  }
  if (value === "true") {
    return "true"
  }

  return fail(`${label} must be true or false, not ${JSON.stringify(value)}`)
}

const readMarketingVersion = () => {
  const version = readJson(join(appDir, "package.json")).version
  if (typeof version !== "string" || version.trim() === "") {
    fail("mobile/package.json has no version: the release tag reads it")
  }

  return version.trim()
}

const resolveRef = (ref) => {
  const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], {
    cwd: repoDir,
    encoding: "utf8",
  })
  const commit = result.stdout?.trim() ?? ""
  if (result.status !== 0 || commit === "") {
    fail(
      `${ref} is not in this checkout: the release check needs the whole history (fetch-depth: 0)`
    )
  }

  return commit
}

const isAncestor = (commit, ref) =>
  spawnSync("git", ["merge-base", "--is-ancestor", commit, ref], {
    cwd: repoDir,
    stdio: "ignore",
  }).status === 0

const requireRunCommitOnMain = (label) => {
  const sha = process.env.GITHUB_SHA?.trim() ?? ""
  if (sha === "") {
    fail("GITHUB_SHA is missing: the release checks the commit of this run")
  }
  const commit = resolveRef(`${sha}^{commit}`)
  resolveRef(MAIN_REF)
  if (!isAncestor(commit, MAIN_REF)) {
    fail(
      `${label} is not on main: ${commit} must be an ancestor of origin/main`
    )
  }
}

const planTagRelease = (ref) => {
  if (!ref.startsWith("refs/tags/")) {
    fail(
      `a push to ${ref} is not a release: only a ${TAG_PREFIX}<version> tag is`
    )
  }
  const tag = ref.slice("refs/tags/".length)
  if (!tag.startsWith(TAG_PREFIX) || tag === TAG_PREFIX) {
    fail(`tag ${tag} is not a release tag: it must start with ${TAG_PREFIX}`)
  }
  const version = readMarketingVersion()
  if (tag !== `${TAG_PREFIX}${version}`) {
    fail(
      `tag ${tag} does not match the version ${version} in mobile/package.json: tag ${TAG_PREFIX}${version}`
    )
  }
  requireRunCommitOnMain(`tag ${tag}`)

  return { platform: "all", profile: "production", submit: "true" }
}

const planDispatch = (ref, platform, profile, submit) => {
  if (ref !== "refs/heads/main") {
    fail(`a dispatch must run from main, not ${ref}`)
  }
  requireRunCommitOnMain("the commit of this dispatch")
  const chosenPlatform = readChoice("the platform", platform, PLATFORMS)
  const chosenProfile = readChoice("the profile", profile, PROFILES)
  const chosenSubmit = readFlag("the submit flag", submit)
  if (chosenProfile === "preview" && chosenSubmit === "true") {
    fail(
      "the preview profile cannot be submitted: only production goes to TestFlight and the Play internal track"
    )
  }

  return {
    platform: chosenPlatform,
    profile: chosenProfile,
    submit: chosenSubmit,
  }
}

const planRelease = () => {
  const event = process.env.GITHUB_EVENT_NAME ?? ""
  const ref = process.env.GITHUB_REF ?? ""
  if (event === "workflow_dispatch") {
    return planDispatch(
      ref,
      process.env.RELEASE_PLATFORM,
      process.env.RELEASE_PROFILE,
      process.env.RELEASE_SUBMIT
    )
  }
  if (event === "push") {
    return planTagRelease(ref)
  }

  return fail(`the ${event || "unknown"} event is not a release`)
}

const requireValue = (name, hint) => {
  const value = process.env[name]?.trim() ?? ""
  if (value === "") {
    fail(`${name} is missing: ${hint}`)
  }

  return value
}

const checkSettings = () => {
  if (readFlag("EXPO_TOKEN_SET", process.env.EXPO_TOKEN_SET) !== "true") {
    fail(
      "EXPO_TOKEN is missing: add an Expo access token as a secret of the mobile-release environment"
    )
  }
  requireValue(
    "EAS_PROJECT_ID",
    "set the repository variable EAS_PROJECT_ID to the Expo project id"
  )
  requireValue(
    "EXPO_OWNER",
    "set the repository variable EXPO_OWNER to the Expo account that owns the project"
  )
  const profile = readChoice(
    "the profile",
    process.env.RELEASE_PROFILE,
    PROFILES
  )
  const platform = readChoice(
    "the platform",
    process.env.RELEASE_PLATFORM,
    PLATFORMS
  )
  if (readFlag("the submit flag", process.env.RELEASE_SUBMIT) !== "true") {
    return
  }
  const submit = readJson(join(appDir, "eas.json")).submit?.[profile] ?? {}
  if (platform !== "ios" && submit.android?.track !== "internal") {
    fail(
      "mobile/eas.json must submit Android to the internal track: the pipeline never publishes to a public track"
    )
  }
  const includesIos = platform !== "android"
  if (includesIos) {
    const ascAppId = submit.ios?.ascAppId
    if (typeof ascAppId !== "string" || ascAppId.trim() === "") {
      fail(
        `mobile/eas.json has no submit.${profile}.ios.ascAppId: add the App Store Connect app id before submitting to TestFlight`
      )
    }
    requireValue(
      "ASC_KEY_ID",
      "set the repository variable ASC_KEY_ID to the Key ID of the ChipIn EAS App Store Connect key"
    )
    requireValue(
      "ASC_ISSUER_ID",
      "set the repository variable ASC_ISSUER_ID to the Issuer ID of the ChipIn EAS App Store Connect key"
    )
    if (
      readFlag("ASC_API_KEY_P8_SET", process.env.ASC_API_KEY_P8_SET) !== "true"
    ) {
      fail(
        "ASC_API_KEY_P8 is missing: add the .p8 contents of the ChipIn EAS App Store Connect key as a secret of the mobile-release environment"
      )
    }
  }
}

const phase = process.argv[2]

if (phase === "ref") {
  const plan = planRelease()
  console.error(
    `mobile-release: ${plan.profile} build for ${plan.platform}, submit ${plan.submit}`
  )
  console.log(`platform=${plan.platform}`)
  console.log(`profile=${plan.profile}`)
  console.log(`submit=${plan.submit}`)
  console.log(
    `testflight=${plan.submit === "true" && plan.platform !== "android"}`
  )
} else if (phase === "secrets") {
  checkSettings()
  console.error("mobile-release: the release settings are complete")
} else {
  fail("usage: release-guard.mjs ref|secrets")
}
