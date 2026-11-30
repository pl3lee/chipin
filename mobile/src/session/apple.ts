// Apple shares the person's name only on the first authorization, and sends
// nulls for every field the person chose not to share.
export type AppleFullName = {
  familyName: string | null
  givenName: string | null
} | null

export type AppleCredential = {
  authorizationCode: string | null
  fullName: AppleFullName
  identityToken: string | null
}

export type AppleSignInRequest = {
  authorization_code: string
  identity_token: string
  invite?: string
  name?: string
  nonce: string
}

export type AppleSessionResult =
  | { outcome: "session"; token: string }
  | { outcome: "signup-closed" }
  | { outcome: "failed" }

type AppleSessionBody = { session_token?: unknown }

const displayName = (fullName: AppleFullName): string | undefined => {
  if (!fullName) {
    return undefined
  }

  const name = [fullName.givenName, fullName.familyName]
    .map((part) => (part ?? "").trim())
    .filter((part) => part !== "")
    .join(" ")

  return name === "" ? undefined : name
}

// appleSignInRequest is what the app sends to POST /v1/auth/apple/mobile, or
// null when Apple returned a credential without the code or token to verify.
export const appleSignInRequest = (
  credential: AppleCredential,
  rawNonce: string,
  invite?: string
): AppleSignInRequest | null => {
  if (!credential.identityToken || !credential.authorizationCode) {
    return null
  }

  const name = displayName(credential.fullName)

  return {
    authorization_code: credential.authorizationCode,
    identity_token: credential.identityToken,
    ...(invite ? { invite } : {}),
    ...(name ? { name } : {}),
    nonce: rawNonce,
  }
}

// readAppleSession reads the server's answer to POST /v1/auth/apple/mobile. An
// invite-only server refuses a stranger with 403, the same refusal the Google
// handoff reports as signup_closed.
export const readAppleSession = async (
  response: Response
): Promise<AppleSessionResult> => {
  if (response.status === 403) {
    return { outcome: "signup-closed" }
  }

  if (!response.ok) {
    return { outcome: "failed" }
  }

  let data: AppleSessionBody
  try {
    data = (await response.json()) as AppleSessionBody
  } catch {
    return { outcome: "failed" }
  }

  if (typeof data.session_token !== "string" || data.session_token === "") {
    return { outcome: "failed" }
  }

  return { outcome: "session", token: data.session_token }
}

// The native sheet reports a person who changed their mind with this code, which
// is not a failure worth showing.
export const isAppleSignInCancellation = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === "ERR_REQUEST_CANCELED"
