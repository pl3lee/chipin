import { execFileSync, spawnSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it } from "vitest"

const guardPath = fileURLToPath(
  new URL("../../scripts/release-guard.mjs", import.meta.url)
)
const committedSubmit: StoreSubmit = JSON.parse(
  readFileSync(new URL("../../eas.json", import.meta.url), "utf8")
).submit

type StoreSubmit = {
  production: {
    android: { track: string; releaseStatus?: string }
    ios?: { ascAppId: string }
  }
}

type RepoOptions = {
  version?: string
  submit?: StoreSubmit
}

type Run = {
  status: number | null
  stdout: string
  stderr: string
}

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

const git = (root: string, args: string[]): string =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "ChipIn test",
      GIT_AUTHOR_EMAIL: "test@getchipin.app",
      GIT_COMMITTER_NAME: "ChipIn test",
      GIT_COMMITTER_EMAIL: "test@getchipin.app",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  })

const makeRepo = (options: RepoOptions = {}): string => {
  const root = mkdtempSync(join(tmpdir(), "chipin-release-"))
  roots.push(root)
  mkdirSync(join(root, "mobile", "scripts"), { recursive: true })
  copyFileSync(guardPath, join(root, "mobile", "scripts", "release-guard.mjs"))
  writeFileSync(
    join(root, "mobile", "package.json"),
    JSON.stringify({ version: options.version ?? "0.1.0" })
  )
  writeFileSync(
    join(root, "mobile", "eas.json"),
    JSON.stringify({ submit: options.submit ?? committedSubmit })
  )
  git(root, ["init", "--quiet"])
  commit(root, "one")
  git(root, ["update-ref", "refs/remotes/origin/main", head(root)])

  return root
}

const commit = (root: string, message: string): string => {
  git(root, ["commit", "--quiet", "--allow-empty", "-m", message])
  return head(root)
}

const head = (root: string): string => git(root, ["rev-parse", "HEAD"]).trim()

const runGuard = (
  root: string,
  phase: "ref" | "secrets",
  env: Record<string, string>
): Run => {
  const result = spawnSync(
    process.execPath,
    [join(root, "mobile", "scripts", "release-guard.mjs"), phase],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        HOME: root,
        NODE_ENV: "test",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        ...env,
      },
    }
  )

  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

const dispatch = (
  root: string,
  env: Record<string, string> = {}
): Record<string, string> => ({
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: head(root),
  RELEASE_PLATFORM: "all",
  RELEASE_PROFILE: "production",
  RELEASE_SUBMIT: "false",
  ...env,
})

const tagPush = (
  root: string,
  tag: string,
  sha = head(root)
): Record<string, string> => ({
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: `refs/tags/${tag}`,
  GITHUB_SHA: sha,
})

const storeSubmit = (
  android: StoreSubmit["production"]["android"],
  ios?: StoreSubmit["production"]["ios"]
): StoreSubmit => ({
  production: { ...(ios === undefined ? {} : { ios }), android },
})

const projectId = "6f1a1c9e-project-id"
const owner = "chipin-owner"

const settings = (
  env: Record<string, string> = {}
): Record<string, string> => ({
  EXPO_TOKEN_SET: "true",
  EAS_PROJECT_ID: projectId,
  EXPO_OWNER: owner,
  RELEASE_PLATFORM: "all",
  RELEASE_PROFILE: "production",
  RELEASE_SUBMIT: "false",
  ...env,
})

const testflight = (
  env: Record<string, string> = {}
): Record<string, string> => ({
  ASC_KEY_ID: "ABCDE12345",
  ASC_ISSUER_ID: "69a6de70-0000-4000-9000-000000000000",
  ASC_API_KEY_P8_SET: "true",
  ...env,
})

describe("release guard, ref phase", () => {
  it("accepts a dispatch from main and prints the plan", () => {
    const root = makeRepo()

    const run = runGuard(
      root,
      "ref",
      dispatch(root, {
        RELEASE_PLATFORM: "ios",
        RELEASE_PROFILE: "preview",
      })
    )

    expect(run.status).toBe(0)
    expect(run.stdout).toBe(
      "platform=ios\nprofile=preview\nsubmit=false\ntestflight=false\n"
    )
  })

  it("refuses a dispatch from another ref", () => {
    const root = makeRepo()

    const run = runGuard(
      root,
      "ref",
      dispatch(root, { GITHUB_REF: "refs/heads/pl3lee/eas-release" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("must run from main")
  })

  it("refuses a dispatch whose commit is not on main", () => {
    const root = makeRepo()
    git(root, ["checkout", "--quiet", "-b", "side"])
    const side = commit(root, "side")

    const run = runGuard(root, "ref", dispatch(root, { GITHUB_SHA: side }))

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("not on main")
  })

  it("refuses to submit a preview build", () => {
    const root = makeRepo()

    const run = runGuard(
      root,
      "ref",
      dispatch(root, { RELEASE_PROFILE: "preview", RELEASE_SUBMIT: "true" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("preview profile cannot be submitted")
  })

  it("refuses an input that is not a choice", () => {
    const root = makeRepo()

    const run = runGuard(
      root,
      "ref",
      dispatch(root, { RELEASE_PLATFORM: "web" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("must be one of all, ios, android")
  })

  it("accepts a tag that names the version and is on main", () => {
    const root = makeRepo()
    const second = commit(root, "two")
    git(root, ["update-ref", "refs/remotes/origin/main", second])

    const run = runGuard(root, "ref", tagPush(root, "mobile-v0.1.0", second))

    expect(run.status).toBe(0)
    expect(run.stdout).toBe(
      "platform=all\nprofile=production\nsubmit=true\ntestflight=true\n"
    )
  })

  it("marks an iOS submit for TestFlight", () => {
    const root = makeRepo()

    const run = runGuard(
      root,
      "ref",
      dispatch(root, { RELEASE_PLATFORM: "ios", RELEASE_SUBMIT: "true" })
    )

    expect(run.stdout).toContain("testflight=true")
  })

  it("does not mark an Android submit for TestFlight", () => {
    const root = makeRepo()

    const run = runGuard(
      root,
      "ref",
      dispatch(root, { RELEASE_PLATFORM: "android", RELEASE_SUBMIT: "true" })
    )

    expect(run.stdout).toContain("testflight=false")
  })

  it("refuses a tag that is not on main", () => {
    const root = makeRepo()
    git(root, ["checkout", "--quiet", "-b", "side"])
    const side = commit(root, "side")

    const run = runGuard(root, "ref", tagPush(root, "mobile-v0.1.0", side))

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("is not on main")
  })

  it("refuses a tag that disagrees with the version", () => {
    const root = makeRepo({ version: "0.2.0" })

    const run = runGuard(root, "ref", tagPush(root, "mobile-v0.1.0"))

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("does not match the version 0.2.0")
  })
})

describe("release guard, secrets phase", () => {
  const appId = { ascAppId: "0000000000" }

  it("accepts a complete release", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings()
    )

    expect(run.status).toBe(0)
    expect(run.stdout).toBe("")
  })

  it("refuses a release without an Expo token", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings({ EXPO_TOKEN_SET: "false" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("EXPO_TOKEN is missing")
  })

  it("refuses a release without a project id", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings({ EAS_PROJECT_ID: "" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("EAS_PROJECT_ID is missing")
  })

  it("refuses a release without the account that owns the project", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings({ EXPO_OWNER: " " })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("EXPO_OWNER is missing")
  })

  it("refuses an iOS submit without an App Store Connect app id", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }) }),
      "secrets",
      settings({ RELEASE_SUBMIT: "true" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("submit.production.ios.ascAppId")
  })

  it("refuses an Android submit to a public track", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "production" }, appId) }),
      "secrets",
      settings({ RELEASE_SUBMIT: "true" })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("internal track")
  })

  it("accepts an iOS submit with the TestFlight settings", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings({ RELEASE_SUBMIT: "true", ...testflight() })
    )

    expect(run.status).toBe(0)
    expect(run.stdout).toBe("")
  })

  it("refuses an iOS submit without the App Store Connect key id", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings({ RELEASE_SUBMIT: "true", ...testflight({ ASC_KEY_ID: "" }) })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("ASC_KEY_ID is missing")
    expect(run.stderr).toContain("repository variable ASC_KEY_ID")
  })

  it("refuses an iOS submit without the App Store Connect key", () => {
    const run = runGuard(
      makeRepo({ submit: storeSubmit({ track: "internal" }, appId) }),
      "secrets",
      settings({
        RELEASE_SUBMIT: "true",
        ...testflight({ ASC_API_KEY_P8_SET: "false" }),
      })
    )

    expect(run.status).toBe(1)
    expect(run.stderr).toContain("ASC_API_KEY_P8 is missing")
    expect(run.stderr).toContain("secret of the mobile-release environment")
  })

  it("accepts an Android submit with the track this repository commits", () => {
    const run = runGuard(
      makeRepo(),
      "secrets",
      settings({ RELEASE_PLATFORM: "android", RELEASE_SUBMIT: "true" })
    )

    expect(run.status).toBe(0)
  })
})
