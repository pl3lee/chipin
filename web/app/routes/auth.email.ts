import { emailSignInMessage } from "@chipin/core/email-sign-in"
import type { ActionFunctionArgs } from "react-router"
import { data, redirect } from "react-router"
import { fetchApi } from "~/lib/api.server"
import { isSameSiteEmailRequest } from "~/lib/email-request"
import { safeReturnToPath } from "~/lib/return-to"
import { setSessionToken } from "~/lib/session.server"

type VerifyResponse = { session_token: string }

export const action = async ({ request }: ActionFunctionArgs) => {
  if (!isSameSiteEmailRequest(request)) return data(null, { status: 403 })
  const form = await request.formData()
  const intent = String(form.get("intent") ?? "")
  const email = String(form.get("email") ?? "").trim()
  const invite = String(form.get("invite") ?? "")
  const returnTo = safeReturnToPath(String(form.get("returnTo") ?? ""))
  const pathname =
    intent === "start" ? "/v1/auth/email/start" : "/v1/auth/email/verify"
  const body =
    intent === "start"
      ? { email }
      : {
          email,
          code: String(form.get("code") ?? ""),
          ...(invite ? { invite } : {}),
        }
  const { response } = await fetchApi(request, {
    body: JSON.stringify(body),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    method: "POST",
    pathname,
  })
  if (!response.ok) {
    let key: string | null = null
    try {
      key = ((await response.json()) as { key?: string }).key ?? null
    } catch {}
    return data(
      { intent, error: emailSignInMessage(key) },
      { status: response.status }
    )
  }
  if (intent === "start") return data({ intent: "sent", email })
  let result: VerifyResponse
  try {
    result = (await response.json()) as VerifyResponse
  } catch {
    return data(
      { intent, error: "Sign-in failed. Try again." },
      { status: 502 }
    )
  }
  if (!result.session_token)
    return data(
      { intent, error: "Sign-in failed. Try again." },
      { status: 502 }
    )
  return redirect(returnTo ?? "/app", {
    headers: { "Set-Cookie": await setSessionToken(result.session_token) },
  })
}
