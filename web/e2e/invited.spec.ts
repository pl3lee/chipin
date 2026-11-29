import { expect, test } from "@playwright/test"

import { e2eEnv } from "./support/env"
import { resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const signUp = async (email: string, name: string) =>
  await fetch(`${e2eEnv.invitedApiUrl}/test/auth/session`, {
    body: JSON.stringify({ email, name }),
    headers: {
      "Content-Type": "application/json",
      "X-Test-Auth-Secret": e2eEnv.authSecret,
    },
    method: "POST",
  })

test.describe("invite-only sign-up", () => {
  test("refuses an email that was not invited", async () => {
    const response = await signUp("stranger@example.com", "Stranger")
    expect(response.status).toBe(403)
    const body = (await response.json()) as { detail: string; key: string }
    expect(body.key).toBe("signup_closed")
    expect(body.detail).toBe("this server is invite-only")
  })

  test("lets an allow-listed email sign up", async () => {
    const response = await signUp(e2eEnv.invitedEmail, "Invited Guest")
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      email: string
      name: string
      user_id: string
    }
    expect(body.email).toBe(e2eEnv.invitedEmail)
    expect(body.name).toBe("Invited Guest")
    expect(body.user_id.length).toBeGreaterThan(0)
  })
})
