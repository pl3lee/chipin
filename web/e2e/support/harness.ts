import { execFile } from "node:child_process"
import { promisify } from "node:util"

import type { Browser, BrowserContext, Page } from "@playwright/test"
import { createCookie, createCookieSessionStorage } from "react-router"

import { e2eEnv, harnessCommand } from "./env"

const run = promisify(execFile)

const SESSION_COOKIE = "chipin_session"
const WELCOME_SKIPPED_COOKIE = "chipin_welcome_skipped"

const sessionStorage = createCookieSessionStorage({
  cookie: {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 7,
    name: SESSION_COOKIE,
    path: "/",
    sameSite: "lax",
    secrets: [e2eEnv.sessionSecret],
    secure: false,
  },
})

export type ApiPerson = {
  id: string
  name: string
  email: string | null
  avatar_url: string
  is_placeholder: boolean
  is_deleted: boolean
}

export type ApiGroup = {
  id: string
  name: string
  kind: string
  default_currency: string
  simplify_debts: boolean
  archived_at: string | null
  created_at: string
  invite_url: string
  members: (ApiPerson & { default_weight: number | null })[]
}

export type ApiItem = {
  id: string
  name: string
  amount_minor: number
  person_ids: string[] | null
}

export type ApiExpense = {
  id: string
  group_id: string | null
  description: string
  category: string
  currency: string
  total_minor: number
  date: string
  deleted_at: string | null
  kind: string
  extras_minor?: number
  items?: ApiItem[] | null
  payers: { person: ApiPerson; paid_minor: number }[]
  shares: { person: ApiPerson; owed_minor: number }[]
  split_method?: string
}

export type ApiSignInMethod = {
  connected: boolean
  email: string | null
  is_private_email: boolean
  provider: string
}

export type ApiTestSession = {
  user_id: string
  email: string
  name: string
  session_token: string
}

export type E2EUser = {
  context: BrowserContext
  page: Page
  person: { id: string; email: string; name: string }
  token: string
}

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

export const waitForStack = async () => {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${e2eEnv.webUrl}/auth/mobile/discovery`)
      if (response.ok) {
        return
      }
    } catch {
      // The stack is still starting.
    }
    await sleep(1000)
  }
  throw new Error(
    `the e2e stack does not answer ${e2eEnv.webUrl}; run e2e/up.sh first`
  )
}

export const requireCurrentWebBuild = async () => {
  await run(harnessCommand("check-web-build.sh"), [
    e2eEnv.webUrl,
    e2eEnv.signedOutWebUrl,
  ])
}

export const resetSeed = async () => {
  await run(harnessCommand("reset.sh"), {
    env: { ...process.env },
    maxBuffer: 10 * 1024 * 1024,
  })
}

export const e2eFetch = (path: string, init: RequestInit = {}) =>
  fetch(`${e2eEnv.apiUrl}${path}`, init)

export const apiFetch = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(`${e2eEnv.apiUrl}${path}`, init)
  if (!response.ok) {
    throw new Error(
      `${init.method ?? "GET"} ${path}: ${response.status} ${await response.text()}`
    )
  }
  return response
}

export const apiJson = async <T>(path: string, init: RequestInit = {}) => {
  const response = await apiFetch(path, init)
  return (await response.json()) as T
}

const jsonInit = (body: unknown, method = "POST"): RequestInit => ({
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
  method,
})

export const devApi = {
  groups: async () =>
    (await apiJson<{ groups: ApiGroup[] }>("/v1/groups?include_archived=true"))
      .groups,
  expenses: async (query = "") =>
    (await apiJson<{ expenses: ApiExpense[] }>(`/v1/expenses${query}`))
      .expenses,
  friends: async () =>
    (await apiJson<{ friends: ApiPerson[] }>("/v1/friends")).friends,
  me: async () =>
    await apiJson<ApiPerson & { default_currency: string }>("/v1/me"),
  patchMe: async (body: { name?: string; default_currency?: string }) =>
    await apiJson("/v1/me", jsonInit(body, "PATCH")),
  signInMethods: async () =>
    (await apiJson<{ methods: ApiSignInMethod[] }>("/v1/me/sign-in-methods"))
      .methods,
}

export type ItemizedLine = {
  amountMinor: number
  name: string
  personIds: string[]
}

export type ItemizedExpenseDraft = {
  currency: string
  date: string
  description: string
  extrasMinor?: number
  groupId: string
  items: ItemizedLine[]
  payerId: string
}

// createItemizedExpense writes a group expense whose lines may name nobody, so a
// spec can start from an open bill without walking the editor. Only a group
// expense that does not repeat may hold an unclaimed line.
export const createItemizedExpense = async (
  draft: ItemizedExpenseDraft
): Promise<ApiExpense> => {
  const extras = draft.extrasMinor ?? 0
  const total = draft.items.reduce((sum, item) => sum + item.amountMinor, 0)

  return await apiJson<ApiExpense>(
    "/v1/expenses",
    jsonInit({
      currency: draft.currency,
      date: draft.date,
      description: draft.description,
      group_id: draft.groupId,
      payers: [{ paid_minor: total + extras, person_id: draft.payerId }],
      split: {
        extras_minor: extras,
        items: draft.items.map((item) => ({
          amount_minor: item.amountMinor,
          name: item.name,
          person_ids: item.personIds,
        })),
        method: "itemized",
      },
      total_minor: total + extras,
    })
  )
}

export type TestSignInIdentity = {
  user_id: string
  provider: string
  subject: string
  email?: string
  client_id?: string
  refresh_token?: string
}

// Only a test server answers these: no suite can walk a real Google or Apple
// consent screen.
export const attachTestIdentity = async (body: TestSignInIdentity) => {
  // The route answers 204, so it is read as an acknowledgement and not as JSON.
  await apiFetch("/test/auth/identity", {
    ...jsonInit(body),
    headers: {
      "Content-Type": "application/json",
      "X-Test-Auth-Secret": e2eEnv.authSecret,
    },
  })
}

export const beginTestConnectGrant = async (
  body: TestSignInIdentity
): Promise<string> => {
  const grant = await apiJson<{ code: string }>("/test/auth/connect-grant", {
    ...jsonInit(body),
    headers: {
      "Content-Type": "application/json",
      "X-Test-Auth-Secret": e2eEnv.authSecret,
    },
  })

  return grant.code
}

// detachSignInMethod accepts a 409: the seed leaves one method, which a cleanup
// cannot remove.
export const detachSignInMethod = async (provider: string) => {
  const response = await e2eFetch(`/v1/me/sign-in-methods/${provider}`, {
    method: "DELETE",
  })
  if (response.ok || response.status === 404 || response.status === 409) {
    return
  }
  throw new Error(
    `DELETE /v1/me/sign-in-methods/${provider}: ${response.status} ${await response.text()}`
  )
}

export const apiAs = async (
  token: string,
  path: string,
  init: RequestInit = {}
) => {
  const response = await fetch(`${e2eEnv.apiUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  })
  if (!response.ok) {
    throw new Error(
      `${init.method ?? "GET"} ${path}: ${response.status} ${await response.text()}`
    )
  }
  return response
}

export const apiJsonAs = async <T>(
  token: string,
  path: string,
  init: RequestInit = {}
) => {
  const response = await apiAs(token, path, init)
  return (await response.json()) as T
}

// needsOnboarding asks for a person who has not finished the flow.
export const createTestUser = async (
  email: string,
  name: string,
  options: { needsOnboarding?: boolean } = {}
) => {
  const session = await apiJson<ApiTestSession>("/test/auth/session", {
    ...jsonInit({
      email,
      name,
      needs_onboarding: options.needsOnboarding ?? false,
    }),
    headers: {
      "Content-Type": "application/json",
      "X-Test-Auth-Secret": e2eEnv.authSecret,
    },
  })
  return session
}

// welcomeSkippedCookie is what the app sets when a completion was unreachable.
const welcomeSkippedCookie = createCookie(WELCOME_SKIPPED_COOKIE, {
  httpOnly: true,
  path: "/",
  sameSite: "lax",
  secrets: [e2eEnv.sessionSecret],
  secure: false,
})

export const welcomeSkippedValue = async (personId: string) => {
  const header = await welcomeSkippedCookie.serialize(personId)
  return header.slice(`${WELCOME_SKIPPED_COOKIE}=`.length).split(";")[0] ?? ""
}

export const setWelcomeSkipped = async (
  context: BrowserContext,
  personId: string
) => {
  await context.addCookies([
    {
      name: WELCOME_SKIPPED_COOKIE,
      url: e2eEnv.webUrl,
      value: await welcomeSkippedValue(personId),
    },
  ])
}

export const hasWelcomeSkipped = async (context: BrowserContext) =>
  (await context.cookies()).some(
    (cookie) => cookie.name === WELCOME_SKIPPED_COOKIE
  )

export const sessionCookie = async (sessionToken: string) => {
  const session = await sessionStorage.getSession()
  session.set("sessionToken", sessionToken)
  const header = await sessionStorage.commitSession(session)
  return header.slice(`${SESSION_COOKIE}=`.length).split(";")[0] ?? ""
}

export const signInAs = async (
  browser: Browser,
  email: string,
  name: string,
  options: { needsOnboarding?: boolean } = {}
): Promise<E2EUser> => {
  const session = await createTestUser(email, name, options)
  const context = await browser.newContext({
    baseURL: e2eEnv.webUrl,
    locale: "en-US",
    timezoneId: "UTC",
    viewport: { height: 1000, width: 1440 },
  })
  await context.addCookies([
    {
      name: SESSION_COOKIE,
      url: e2eEnv.webUrl,
      value: await sessionCookie(session.session_token),
    },
  ])
  const page = await context.newPage()
  return {
    context,
    page,
    person: { email: session.email, id: session.user_id, name: session.name },
    token: session.session_token,
  }
}

export const invitedApi = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(`${e2eEnv.invitedApiUrl}${path}`, init)
  return response
}
