import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, open } from "node:fs/promises"
import { fileURLToPath } from "node:url"

import { chromium, expect, test } from "@playwright/test"

import { seededGroup } from "../support/app"
import { todayIso } from "../support/dates"
import { e2eEnv } from "../support/env"
import { createItemizedExpense, resetSeed } from "../support/harness"

const TIME_LIMIT = process.env.BOMBADIL_TIME_LIMIT ?? "1m"
const specification = fileURLToPath(
  new URL("./specification.ts", import.meta.url)
)

const unclaimedBillPath = async () => {
  const group = await seededGroup("Sunday suppers")
  const [payer] = group.members
  const bill = await createItemizedExpense({
    currency: group.default_currency,
    date: todayIso(),
    description: "Unclaimed bill",
    extrasMinor: 560,
    groupId: group.id,
    items: [
      { amountMinor: 2400, name: "Pasta", personIds: [] },
      { amountMinor: 2000, name: "Risotto", personIds: [] },
      { amountMinor: 1200, name: "Wine", personIds: [] },
    ],
    payerId: payer.id,
  })
  return `/app/groups/${group.id}?expense=${bill.id}`
}

const startPages = [
  { name: "home", path: async () => "/app" },
  {
    name: "group balances",
    path: async () =>
      `/app/groups/${(await seededGroup("Maple Street")).id}/balances`,
  },
  { name: "unclaimed bill", path: unclaimedBillPath },
]

for (const { name, path } of startPages) {
  test(`explores from ${name}`, async ({ browserName: _ }, testInfo) => {
    await resetSeed()
    const startUrl = `${e2eEnv.webUrl}${await path()}`
    await mkdir(testInfo.outputDir, { recursive: true })
    const log = await open(testInfo.outputPath("bombadil.log"), "w")

    const bombadil = spawn(
      "bombadil",
      [
        "browser",
        "fuzz",
        "--headless",
        ...(process.env.CI ? ["--no-sandbox"] : []),
        "--no-screenshots",
        "--exit-on-violation",
        "--time-limit-fuzz",
        TIME_LIMIT,
        "--time-limit-run",
        "30s",
        "--output-path",
        testInfo.outputPath("run.bin"),
        startUrl,
        specification,
      ],
      {
        env: { ...process.env, CHROME: chromium.executablePath() },
        stdio: ["ignore", log.fd, log.fd],
      }
    )
    const [exitCode] = await once(bombadil, "exit")
    await log.close()
    expect(exitCode, `see ${testInfo.outputDir}`).toBe(0)
  })
}
