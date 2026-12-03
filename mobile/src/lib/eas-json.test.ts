import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { EasJsonAccessor, EasJsonUtils } from "@expo/eas-json"
import { describe, expect, it } from "vitest"

type MobilePackage = { devDependencies: { "@expo/eas-json"?: string } }

const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8")

const mobilePath = fileURLToPath(new URL("../..", import.meta.url))

describe("eas.json", () => {
  it("passes the validation the pinned EAS CLI runs", async () => {
    const accessor = EasJsonAccessor.fromProjectPath(mobilePath)

    await expect(
      EasJsonUtils.getBuildProfileNamesAsync(accessor)
    ).resolves.toEqual(["development", "preview", "production"])
  })

  // @expo/eas-json is the validator inside eas-cli and both ship one version,
  // so the check above only guards what the release workflow pins while these
  // two stay equal.
  it("is checked by the EAS CLI version the release pins", () => {
    const releaseWorkflow = read(
      "../../../.github/workflows/mobile-release.yml"
    )
    const cliVersion = releaseWorkflow.match(/EAS_CLI_VERSION: (\S+)/)?.[1]
    const mobilePackage: MobilePackage = JSON.parse(read("../../package.json"))

    expect(mobilePackage.devDependencies["@expo/eas-json"]).toBe(cliVersion)
  })
})
