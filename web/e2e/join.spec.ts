import { devices, expect, test } from "@playwright/test"

import { expectToast, seededGroup } from "./support/app"
import { e2eEnv } from "./support/env"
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
      kai.page.getByRole("heading", { level: 1, name: "Which one is you?" })
    ).toBeVisible()
    await expect(
      kai.page.getByText(
        "These people are in Maple Street. Pick yourself to keep their expenses."
      )
    ).toBeVisible()
    await expect(kai.page.getByText("2 people")).toBeVisible()
    await kai.page.getByRole("radio", { name: /I'm not on this list/ }).check()
    await expect(
      kai.page.getByText("Claiming keeps their expenses")
    ).toHaveCount(0)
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

    await expect(
      kai.page.getByRole("heading", { level: 1, name: "Which one is you?" })
    ).toBeVisible()
    await expect(
      kai.page.getByRole("button", { name: "Join Sunday suppers" })
    ).toBeDisabled()
    await kai.page.getByRole("radio", { name: /Sam Rivera/ }).check()
    await expect(
      kai.page.getByText("Claiming keeps their expenses")
    ).toBeVisible()
    await expect(
      kai.page.getByText(
        "You will see every expense Sam Rivera added, and their balances move to you."
      )
    ).toBeVisible()
    await kai.page.getByRole("button", { name: "Join as Sam Rivera" }).click()
    await expectToast(kai.page, "You are Sam Rivera in Sunday suppers.")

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

  test("offers the app to a phone and hides the offer on a desktop", async ({
    browser,
    page,
  }) => {
    const path = await invitePath("Lisbon trip")
    const token = path.split("/").pop() ?? ""
    const appLink = `chipin://join/${token}?server=${encodeURIComponent(e2eEnv.webUrl)}`

    await page.goto(path)
    await expect(
      page.getByRole("heading", { level: 1, name: "Lisbon trip" })
    ).toBeVisible()
    await expect(page.getByText("Lisbon trip").first()).toBeVisible()

    const iphone = await browser.newContext({
      ...devices["iPhone 13"],
      baseURL: e2eEnv.webUrl,
    })
    const phone = await iphone.newPage()
    await phone.goto(path)
    await expect(phone.getByText("Have the ChipIn app?")).toBeVisible()
    await expect(
      phone.getByRole("link", { name: "Open in the ChipIn app" })
    ).toHaveAttribute("href", appLink)
    await expect(
      phone.getByRole("link", { name: "Get ChipIn on the App Store" })
    ).toHaveAttribute("href", "https://apps.apple.com/app/id6842276306")
    await expect(
      phone.locator('meta[name="apple-itunes-app"]')
    ).toHaveAttribute("content", "app-id=6842276306")
    await iphone.close()

    await expect(page.getByText("Have the ChipIn app?")).toHaveCount(0)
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
