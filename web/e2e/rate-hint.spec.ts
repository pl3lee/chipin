import { expect, test } from "@playwright/test"

import { openEditorInGroup } from "./support/expense"
import { resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("expense rate hint", () => {
  test("converts the amount into the group's currency and switches to it", async ({
    page,
  }) => {
    const dialog = await openEditorInGroup(page, "Maple Street")
    await dialog.getByLabel("Description").fill("E2E rate hint lunch")
    await dialog.getByRole("textbox", { name: /^Amount in/ }).fill("50")
    await dialog.getByLabel("Currency", { exact: true }).selectOption("CAD")

    const hint = dialog.getByRole("button", {
      name: "Use $40.00 at today's rate",
    })
    await expect(hint).toBeVisible()

    await hint.click()

    await expect(dialog.getByLabel("Currency", { exact: true })).toHaveValue(
      "USD"
    )
    await expect(
      dialog.getByRole("textbox", { name: "Amount in USD" })
    ).toHaveValue("40.00")
    await expect(hint).toHaveCount(0)
  })
})
