import { createHash, randomBytes } from "node:crypto"

import { expect, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import { e2eEnv } from "./support/env"
import { apiJson, e2eFetch, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

type Connection = { id: string; client: { name: string } }

// A seed reset leaves approved grants alone, so each test starts from no
// connected agent at all.
const clearConnections = async () => {
  const connections = await apiJson<Connection[]>("/v1/oauth/connections")
  for (const connection of connections) {
    await e2eFetch(`/v1/oauth/connections/${connection.id}`, {
      method: "DELETE",
    })
  }
}

test.beforeEach(async () => {
  await clearConnections()
})

type RegisteredClient = {
  client_id: string
  client_name: string
  redirect_uris?: string[]
}

type DeviceAuthorization = {
  device_code: string
  user_code: string
  verification_uri: string
}

type Tokens = {
  access_token: string
  refresh_token: string
  scope: string
}

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"

const postForm = (url: string, values: Record<string, string>) =>
  fetch(url, {
    body: new URLSearchParams(values),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    method: "POST",
  })

const registerClient = async (
  name: string,
  redirectURIs: string[] = [],
  grantTypes: string[] = []
): Promise<RegisteredClient> => {
  const response = await fetch(`${e2eEnv.apiUrl}/oauth2/register`, {
    body: JSON.stringify({
      client_name: name,
      grant_types: grantTypes,
      redirect_uris: redirectURIs,
    }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  })

  expect(response.status).toBe(201)
  return (await response.json()) as RegisteredClient
}

const startDeviceAuthorization = async (clientId: string) => {
  const response = await postForm(
    `${e2eEnv.apiUrl}/oauth2/device_authorization`,
    { client_id: clientId }
  )

  expect(response.status).toBe(200)
  return (await response.json()) as DeviceAuthorization
}

// deviceTokens polls the token endpoint the way an agent without a browser
// does: an approval that already went through answers with the tokens.
const deviceTokens = async (clientId: string, deviceCode: string) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await postForm(`${e2eEnv.webUrl}/oauth2/token`, {
      client_id: clientId,
      device_code: deviceCode,
      grant_type: DEVICE_GRANT,
    })

    if (response.ok) {
      return (await response.json()) as Tokens
    }

    const body = (await response.json()) as { error?: string }
    if (body.error !== "authorization_pending" && body.error !== "slow_down") {
      throw new Error(`device token failed: ${JSON.stringify(body)}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }

  throw new Error("the device grant was never approved")
}

const meWithToken = (accessToken: string) =>
  fetch(`${e2eEnv.apiUrl}/v1/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })

const codeChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url")

test.describe("agent authorization", () => {
  test("approves a device code, then disconnects the agent it connected", async ({
    page,
  }) => {
    const name = `E2E device agent ${Date.now()}`
    const client = await registerClient(
      name,
      [],
      [DEVICE_GRANT, "refresh_token"]
    )
    const device = await startDeviceAuthorization(client.client_id)

    await openApp(page, "/app/settings?tab=agents")
    await expect(page.getByText("No agents connected yet")).toBeVisible()

    await page.goto(`/device?user_code=${encodeURIComponent(device.user_code)}`)
    await expect(
      page.getByRole("heading", { name: "Approve a device" })
    ).toBeVisible()
    await expect(page.getByLabel("Code")).toHaveValue(device.user_code)

    await page.getByRole("button", { name: "Continue" }).click()
    await expect(page.getByRole("heading", { name })).toBeVisible()
    await expect(page.getByText("Not verified by ChipIn")).toBeVisible()
    await expect(
      page.getByText("See your groups, friends, expenses and balances")
    ).toBeVisible()
    await expect(
      page.getByText("Add and change expenses, payments and groups")
    ).toBeVisible()

    await page.getByRole("button", { name: "Allow" }).click()
    await expect(page.getByText(`${name} is connected.`)).toBeVisible()
    await expect(page.getByText("You can go back to it.")).toBeVisible()

    const tokens = await deviceTokens(client.client_id, device.device_code)
    expect(tokens.access_token.startsWith("cia_")).toBe(true)
    expect(await meWithToken(tokens.access_token)).toMatchObject({
      status: 200,
    })

    await openApp(page, "/app/settings?tab=agents")
    const row = page.getByRole("listitem").filter({ hasText: name })
    await expect(row).toBeVisible()
    await expect(row.getByText("Can read and change")).toBeVisible()
    await expect(row.getByText(/Connected [A-Z][a-z]{2} \d/)).toBeVisible()
    await expect(row).not.toContainText("Last used Not used yet")

    await row.getByRole("button", { name: "Disconnect" }).click()
    const confirm = page.getByRole("dialog", { name: `Disconnect ${name}?` })
    await expect(confirm).toContainText(`${name} loses access at once.`)
    await confirm.getByRole("button", { name: "Disconnect" }).click()

    await expectToast(page, `${name} disconnected.`)
    await expect(
      page.getByRole("listitem").filter({ hasText: name })
    ).toHaveCount(0)
    expect(await meWithToken(tokens.access_token)).toMatchObject({
      status: 401,
    })
  })

  test("allows a browser client and sends its code back to the loopback URL", async ({
    page,
  }) => {
    const name = `E2E browser agent ${Date.now()}`
    const redirectURI = "http://127.0.0.1:45871/callback"
    const client = await registerClient(name, [redirectURI])
    const verifier = randomBytes(32).toString("base64url")

    const callback = new Promise<URL>((resolve) => {
      void page.route("http://127.0.0.1:45871/**", (route) => {
        resolve(new URL(route.request().url()))
        return route.fulfill({ body: "Signed in", contentType: "text/html" })
      })
    })

    const authorize = new URLSearchParams({
      client_id: client.client_id,
      code_challenge: codeChallenge(verifier),
      code_challenge_method: "S256",
      redirect_uri: redirectURI,
      response_type: "code",
      scope: "api.read api.write",
      state: "e2e-code-state",
    })
    await page.goto(`/oauth2/authorize?${authorize.toString()}`)

    await expect(page).toHaveURL(/\/authorize\?request=/)
    await expect(page.getByRole("heading", { name })).toBeVisible()
    await expect(page.getByText("Not verified by ChipIn")).toBeVisible()
    await expect(page.getByText("Signed in as")).toBeVisible()

    await page.getByRole("button", { name: "Allow" }).click()

    const redirected = await callback
    expect(redirected.pathname).toBe("/callback")
    expect(redirected.searchParams.get("state")).toBe("e2e-code-state")
    const code = redirected.searchParams.get("code")
    expect(code).toBeTruthy()

    // The token request goes through the web app's own /oauth2 proxy, the way a
    // client that discovered the server's public origin asks for it.
    const response = await postForm(`${e2eEnv.webUrl}/oauth2/token`, {
      client_id: client.client_id,
      code: code ?? "",
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectURI,
    })
    expect(response.status).toBe(200)

    const tokens = (await response.json()) as Tokens
    expect(tokens.access_token.startsWith("cia_")).toBe(true)
    expect(tokens.scope).toBe("api.read api.write")
  })

  test("explains a consent link that no longer works", async ({ page }) => {
    await page.goto("/authorize?error=invalid_client")
    await expect(
      page.getByText(
        "This agent is not registered on this ChipIn server. Start again from your agent."
      )
    ).toBeVisible()

    await page.goto("/authorize?request=00000000-0000-0000-0000-000000000000")
    await expect(
      page.getByText(
        "This sign-in link has expired. Start again from your agent."
      )
    ).toBeVisible()
    await expect(page.getByRole("link", { name: "Go to ChipIn" })).toBeVisible()
  })

  test("denies a browser client with access_denied", async ({ page }) => {
    const name = `E2E denied agent ${Date.now()}`
    const redirectURI = "http://127.0.0.1:45872/callback"
    const client = await registerClient(name, [redirectURI])
    const verifier = randomBytes(32).toString("base64url")

    const callback = new Promise<URL>((resolve) => {
      void page.route("http://127.0.0.1:45872/**", (route) => {
        resolve(new URL(route.request().url()))
        return route.fulfill({ body: "Denied", contentType: "text/html" })
      })
    })

    const authorize = new URLSearchParams({
      client_id: client.client_id,
      code_challenge: codeChallenge(verifier),
      code_challenge_method: "S256",
      redirect_uri: redirectURI,
      response_type: "code",
      scope: "api.read",
      state: "e2e-deny-state",
    })
    await page.goto(`/oauth2/authorize?${authorize.toString()}`)

    await expect(page.getByRole("heading", { name })).toBeVisible()
    await page.getByRole("button", { name: "Deny" }).click()

    const redirected = await callback
    expect(redirected.searchParams.get("error")).toBe("access_denied")
    expect(redirected.searchParams.get("state")).toBe("e2e-deny-state")
    expect(redirected.searchParams.get("code")).toBeNull()
  })
})
