import { expect, test } from "@playwright/test"

import { openApp } from "./support/app"
import { todayIso } from "./support/dates"
import {
  type ApiGroup,
  type ApiPerson,
  apiJson,
  createItemizedExpense,
  devApi,
  resetSeed,
} from "./support/harness"

const post = <T>(path: string, body: object) =>
  apiJson<T>(path, {
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  })

const FRIEND = "W".repeat(80)
const SETTLED_FRIEND = "S".repeat(80)
const GROUP = "G".repeat(80)
const EXPENSE = "D".repeat(80)

test("long unbroken names fit every page at 320 pixels", async ({ page }) => {
  await resetSeed()
  const me = await devApi.me()
  const friend = await post<ApiPerson>("/v1/friends", { name: FRIEND })
  await post<ApiPerson>("/v1/friends", { name: SETTLED_FRIEND })
  const group = await post<ApiGroup>("/v1/groups", {
    default_currency: "USD",
    kind: "home",
    name: GROUP,
  })
  await post(`/v1/groups/${group.id}/members`, { person_id: friend.id })
  await createItemizedExpense({
    currency: "USD",
    date: todayIso(),
    description: EXPENSE,
    groupId: group.id,
    items: [
      { amountMinor: 1200, name: "I".repeat(80), personIds: [friend.id] },
    ],
    payerId: me.id,
  })

  const expectFits = async (path: string, name: string) => {
    await test.step(path, async () => {
      await openApp(page, path)
      if (path === "/app") {
        await page.getByRole("button", { name: /^Show .* settled/ }).click()
      }
      await expect(
        page.getByText(name).filter({ visible: true }).first()
      ).toBeVisible()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBe(320)
    })
  }

  await page.setViewportSize({ height: 800, width: 320 })
  await expectFits("/app", SETTLED_FRIEND)
  await expectFits("/app/activity", EXPENSE)
  await expectFits("/app/expenses", EXPENSE)
  await expectFits("/app/friends", FRIEND)
  await expectFits(`/app/friends/${friend.id}`, FRIEND)
  await expectFits("/app/groups", GROUP)
  await expectFits(`/app/groups/${group.id}`, GROUP)
  await expectFits(`/app/groups/${group.id}/balances`, FRIEND)
  await expectFits(`/app/groups/${group.id}/settings`, FRIEND)
})
