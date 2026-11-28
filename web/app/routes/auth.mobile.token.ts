import type { ActionFunctionArgs } from "react-router"

import { redeemHandoffCode } from "~/lib/mobile-handoff.server"

type TokenRequestBody = {
  code: string
  codeVerifier: string
}

type TokenSuccessBody = {
  sessionToken: string
}

type TokenErrorBody = {
  error: "invalid_grant"
}

const jsonResponse = (
  body: TokenSuccessBody | TokenErrorBody,
  status: number
) =>
  new Response(JSON.stringify(body), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
    status,
  })

const invalidGrant = () => jsonResponse({ error: "invalid_grant" }, 400)

const readTokenRequest = async (
  request: Request
): Promise<TokenRequestBody | null> => {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return null
  }

  if (typeof body !== "object" || body === null) {
    return null
  }

  const { code, code_verifier: codeVerifier } = body as {
    code?: unknown
    code_verifier?: unknown
  }
  if (typeof code !== "string" || typeof codeVerifier !== "string") {
    return null
  }

  return { code, codeVerifier }
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const tokenRequest = await readTokenRequest(request)
  if (!tokenRequest) {
    return invalidGrant()
  }

  const redeemed = await redeemHandoffCode(tokenRequest)

  return redeemed
    ? jsonResponse({ sessionToken: redeemed.sessionToken }, 200)
    : invalidGrant()
}
