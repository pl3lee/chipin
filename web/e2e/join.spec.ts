import { expect, test } from "@playwright/test"

import { expectToast, seededGroup } from "./support/app"
import { devApi, resetSeed, signInAs } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const invitePath = async (groupName: string) => {
  const group = await seededGroup(groupName)
  const url = new URL(group.invite_url, "http://127.0.0.1")
  return url.pathname
}

test.describe("join", () => {
  test("joins a group from an invite link", async ({ browser }) => {
    const kai = await signInAs(browser, "kai@example.com", "Kai Larsen")
    const group = await seededGroup("Maple Street")
    await kai.page.goto(await invitePath("Maple Street"))

    await expect(
      kai.page.getByRole("heading", { level: 1, name: "Join Maple Street" })
    ).toBeVisible()
    await expect(kai.page.getByText("2 members")).toBeVisible()
    await kai.page.getByRole("button", { name: "Join Maple Street" }).click()

    await expectToast(kai.page, "You joined Maple Street.")
    await expect(
      kai.page.getByRole("heading", { level: 1, name: "Maple Street" })
    ).toBeVisible()
    await expect(kai.page.getByText("3 people")).toBeVisible()

    const groups = await devApi.groups()
    const joined = groups.find((candidate) => candidate.id === group.id)
    expect(joined?.members.some((member) => member.id === kai.person.id)).toBe(
      true
    )
    await kai.context.close()
  })

  test("claims a placeholder when joining", async ({ browser }) => {
    const kai = await signInAs(browser, "kai-claim@example.com", "Kai Claim")
    const group = await seededGroup("Sunday suppers")
    const sam = (await devApi.friends()).find(
      (friend) => friend.name === "Sam Rivera"
    )
    if (!sam) {
      throw new Error("the seed has no Sam Rivera")
    }
    await kai.page.goto(await invitePath("Sunday suppers"))

    await kai.page.getByRole("radio", { name: /Sam Rivera/ }).check()
    await kai.page.getByRole("button", { name: "Join Sunday suppers" }).click()
    await expectToast(kai.page, "You joined Sunday suppers.")

    const groups = await devApi.groups()
    const joined = groups.find((candidate) => candidate.id === group.id)
    const ids = joined?.members.map((member) => member.id) ?? []
    expect(ids).toContain(kai.person.id)
    expect(ids).not.toContain(sam.id)
    await kai.context.close()
  })

  test("shows when I am already a member", async ({ page }) => {
    await page.goto(await invitePath("Lisbon trip"))

    await expect(page.getByText("You are already a member")).toBeVisible()
    await page.getByRole("button", { name: "Open Lisbon trip" }).click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Lisbon trip" })
    ).toBeVisible()
  })

  test("explains an invalid invite link", async ({ browser }) => {
    const kai = await signInAs(
      browser,
      "kai-invalid@example.com",
      "Kai Invalid"
    )
    await kai.page.goto("/join/not-a-real-token")

    await expect(
      kai.page.getByText("This invite link is not valid")
    ).toBeVisible()
    await expect(
      kai.page.getByRole("button", { name: "Go to your groups" })
    ).toBeVisible()
    await kai.context.close()
  })
})
