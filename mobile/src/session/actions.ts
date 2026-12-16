import * as AppleAuthentication from "expo-apple-authentication"
import * as Linking from "expo-linking"
import * as WebBrowser from "expo-web-browser"
import { Platform } from "react-native"

import { inviteTokenFromUrl } from "@/lib/group-invite"
import { defaultServerUrl, isReleaseBuild } from "@/lib/runtime-config"
import type { ServerCheckSuccess } from "@/lib/server-check"
import { checkServer, ServerCheckError } from "@/lib/server-check"
import { parseServerAddress } from "@/lib/server-url"

import type { Discovery } from "./api"
import {
  discoverServer,
  exchangeCodeForToken,
  fetchLocalBypassToken,
  requestAppleSession,
  requestEmailCode,
  requestEmailSession,
  requestReviewSession,
  SIGNUP_CLOSED_MESSAGE,
} from "./api"
import { appleSignInRequest, isAppleSignInCancellation } from "./apple"
import {
  type BrowserSignInProvider,
  browserSignInRedirectPath,
  browserSignInStartUrl,
} from "./handoff"
import { beginSession, endSession } from "./lifecycle"
import { createNonce, createPkcePair, createState } from "./pkce"
import {
  adoptServer,
  describeSessionError,
  getSession,
  keepPendingInvite,
  markNeedsSignIn,
  type PendingInvite,
} from "./store"

const singleParam = (value: string | string[] | undefined): string | null => {
  if (typeof value === "string") {
    return value
  }
  if (Array.isArray(value) && value.length === 1 && value[0] !== undefined) {
    return value[0]
  }
  return null
}

export type SessionActions = {
  changeServer: () => Promise<void>
  connect: (input: string) => Promise<void>
  connectForInvite: (
    origin: string,
    token: string,
    pasted: string | null
  ) => Promise<void>
  continueLocal: () => Promise<void>
  retry: () => Promise<void>
  signInWithApple: () => Promise<void>
  signInWithGoogle: () => Promise<void>
  signInWithReview: (email: string, password: string) => Promise<void>
  sendEmailCode: (email: string) => Promise<void>
  signInWithEmailCode: (email: string, code: string) => Promise<void>
  signOut: () => Promise<void>
}

type PreparedTarget = {
  check: ServerCheckSuccess
  discovery: Discovery
  localToken: string | null
  origin: string
}

const requireOrigin = (): string => {
  const origin = getSession().origin
  if (!origin) {
    throw new Error("Connect to your server first.")
  }
  return origin
}

export const createSessionActions = (): SessionActions => {
  const signOut = async () => {
    await endSession("sign-out")
  }

  const changeServer = async () => {
    await endSession("server-change")
  }

  const checkTargetServer = async (
    origin: string
  ): Promise<ServerCheckSuccess> => {
    const official = origin === defaultServerUrl
    const check = await checkServer(origin, { official })
    if (check.status !== "ok") {
      throw new ServerCheckError(check)
    }
    return check
  }

  const prepareTarget = async (origin: string): Promise<PreparedTarget> => {
    const check = await checkTargetServer(origin)
    const discovery = await discoverServer(origin)
    const localToken =
      discovery.signIn === "local-bypass"
        ? await fetchLocalBypassToken(origin)
        : null
    return { check, discovery, localToken, origin }
  }

  const adoptTarget = async (
    { check, discovery, localToken, origin }: PreparedTarget,
    invite: PendingInvite | null
  ) => {
    if (invite !== null) {
      keepPendingInvite(invite)
    }

    // The server's own answer to who may sign up wins over the web app's.
    const server: Discovery = { ...discovery, signup: check.signupMode }

    if (discovery.signIn === "local-bypass") {
      const token = localToken ?? (await fetchLocalBypassToken(origin))
      await beginSession(token, { discovery: server, origin })
      return
    }

    await adoptServer(origin, server, null)
  }

  const connect = async (input: string) => {
    const { origin } = parseServerAddress(input, {
      allowRemoteHttp: !isReleaseBuild,
    })
    const target = await prepareTarget(origin)
    const token = inviteTokenFromUrl(input)
    await adoptTarget(target, token ? { pasted: null, token } : null)
  }

  const connectForInvite = async (
    origin: string,
    token: string,
    pasted: string | null
  ) => {
    const target = await prepareTarget(
      parseServerAddress(origin, { allowRemoteHttp: !isReleaseBuild }).origin
    )
    if (getSession().origin !== null) {
      await changeServer()
    }
    await adoptTarget(target, { pasted, token })
  }

  const continueLocal = async () => {
    const origin = requireOrigin()
    try {
      await beginSession(await fetchLocalBypassToken(origin))
    } catch (error) {
      markNeedsSignIn({ message: describeSessionError(error) })
    }
  }

  const retry = async () => {
    const origin = requireOrigin()
    markNeedsSignIn({ message: null })
    try {
      const target = await prepareTarget(origin)
      await adoptTarget(target, null)
    } catch (error) {
      markNeedsSignIn({ message: describeSessionError(error) })
    }
  }

  // Both providers sign in through the browser where there is no native sheet:
  // the web app keeps the PKCE challenge and app state, and the provider start
  // it forwards to only decides which account page the person sees.
  const signInWithBrowser = async (provider: BrowserSignInProvider) => {
    const origin = requireOrigin()
    const { pendingInvite } = getSession()
    const redirectUri = Linking.createURL(browserSignInRedirectPath)
    const { verifier, challenge } = await createPkcePair()
    const expectedState = createState()

    const startUrl = browserSignInStartUrl(origin, provider, {
      codeChallenge: challenge,
      invite: pendingInvite?.token ?? null,
      redirectUri,
      state: expectedState,
    })

    const result = await WebBrowser.openAuthSessionAsync(startUrl, redirectUri)

    if (result.type !== "success") {
      return
    }

    const parsed = Linking.parse(result.url)
    const params = parsed.queryParams ?? {}
    const returnedState = singleParam(params.state)
    if (returnedState !== expectedState) {
      throw new Error(
        "The sign-in response did not match this request. Try again."
      )
    }

    const authError = singleParam(params.error)
    if (authError === "signup_closed") {
      throw new Error(SIGNUP_CLOSED_MESSAGE)
    }
    if (authError !== null) {
      throw new Error(
        provider === "apple"
          ? "Apple sign-in failed. Try again."
          : "Google sign-in failed. Try again."
      )
    }

    const code = singleParam(params.code)
    if (!code) {
      throw new Error("That sign-in did not return a code. Try again.")
    }

    const token = await exchangeCodeForToken(origin, code, verifier)
    await beginSession(token)
  }

  const signInWithGoogle = async () => signInWithBrowser("google")

  // iOS keeps the native sheet: it proves the identity to Apple, and the server
  // verifies the identity token it hands back before issuing the same session
  // the browser handoff would. Android has no Apple sheet, so it takes that
  // handoff with provider=apple.
  const signInWithAppleSheet = async () => {
    const origin = requireOrigin()
    const { pendingInvite } = getSession()
    const nonce = await createNonce()

    let credential: AppleAuthentication.AppleAuthenticationCredential
    try {
      credential = await AppleAuthentication.signInAsync({
        nonce: nonce.hashed,
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      })
    } catch (error) {
      if (isAppleSignInCancellation(error)) {
        return
      }
      throw error
    }

    const request = appleSignInRequest(
      credential,
      nonce.raw,
      pendingInvite?.token ?? undefined
    )
    if (!request) {
      throw new Error(
        "Apple did not return a sign-in we can verify. Try again."
      )
    }

    const token = await requestAppleSession(origin, request)
    await beginSession(token)
  }

  const signInWithApple = async () => {
    if (Platform.OS !== "ios") {
      return signInWithBrowser("apple")
    }
    return signInWithAppleSheet()
  }

  // The App Review sign-in is the server's own password form, not a provider
  // round trip: the token it returns is stored like any other session.
  const signInWithReview = async (email: string, password: string) => {
    const origin = requireOrigin()
    const token = await requestReviewSession(origin, email, password)
    await beginSession(token)
  }

  const sendEmailCode = async (email: string) =>
    requestEmailCode(requireOrigin(), email)
  const signInWithEmailCode = async (email: string, code: string) => {
    const { pendingInvite } = getSession()
    await beginSession(
      await requestEmailSession(
        requireOrigin(),
        email,
        code,
        pendingInvite?.token ?? null
      )
    )
  }

  return {
    changeServer,
    connect,
    connectForInvite,
    continueLocal,
    retry,
    signInWithApple,
    signInWithGoogle,
    signInWithReview,
    sendEmailCode,
    signInWithEmailCode,
    signOut,
  }
}
