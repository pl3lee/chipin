import type { QueryClient } from "@tanstack/react-query"
import * as Linking from "expo-linking"
import * as WebBrowser from "expo-web-browser"

import { inviteTokenFromUrl } from "@/lib/group-invite"
import { defaultServerUrl, isReleaseBuild } from "@/lib/runtime-config"
import { checkServer, ServerCheckError } from "@/lib/server-check"
import { parseServerAddress } from "@/lib/server-url"

import type { Discovery } from "./api"
import {
  discoverServer,
  exchangeCodeForToken,
  fetchLocalBypassToken,
  requestLogout,
} from "./api"
import { createPkcePair, createState } from "./pkce"
import {
  adoptServer,
  adoptServerForSignIn,
  bootstrapLocalSession,
  clearServer,
  clearToken,
  describeSessionError,
  getSession,
  keepPendingInvite,
  markNeedsSignIn,
  markReady,
  persistToken,
} from "./store"

const SIGNUP_CLOSED_MESSAGE =
  "This server is invite-only. Ask someone who uses it to add you by your email, or to send you an invite link."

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
  continueLocal: () => Promise<void>
  retry: () => Promise<void>
  signInWithGoogle: () => Promise<void>
  signOut: () => Promise<void>
}

type ActionDependencies = {
  queryClient: QueryClient
}

const requireOrigin = (): string => {
  const origin = getSession().origin
  if (!origin) {
    throw new Error("Connect to your server first.")
  }
  return origin
}

export const createSessionActions = ({
  queryClient,
}: ActionDependencies): SessionActions => {
  const signOut = async () => {
    const { origin, token } = getSession()
    if (origin && token) {
      await requestLogout(origin, token)
    }
    await clearToken()
    markNeedsSignIn()
    queryClient.clear()
  }

  const changeServer = async () => {
    const { origin, token } = getSession()
    if (origin && token) {
      await requestLogout(origin, token)
    }
    await clearServer()
    queryClient.clear()
  }

  const connect = async (input: string) => {
    const { origin } = parseServerAddress(input, {
      allowRemoteHttp: !isReleaseBuild,
    })
    const official = origin === defaultServerUrl
    const check = await checkServer(origin, { official })
    if (check.status !== "ok") {
      throw new ServerCheckError(check)
    }

    const discovery = await discoverServer(origin)
    const invite = inviteTokenFromUrl(input)
    if (invite) {
      keepPendingInvite(invite)
    }

    // The server's own answer to who may sign up wins over the web app's.
    const server: Discovery = { ...discovery, signup: check.signupMode }

    if (discovery.signIn === "local-bypass") {
      const token = await fetchLocalBypassToken(origin)
      await adoptServer(origin, server, token)
      return
    }

    await adoptServerForSignIn(origin, server)
  }

  const continueLocal = async () => {
    await bootstrapLocalSession(requireOrigin())
  }

  const retry = async () => {
    const origin = requireOrigin()
    markNeedsSignIn({ message: null })
    try {
      const discovery = await discoverServer(origin)
      if (discovery.signIn === "local-bypass") {
        const token = await fetchLocalBypassToken(origin)
        await adoptServer(origin, discovery, token)
        return
      }
      await adoptServerForSignIn(origin, discovery)
    } catch (error) {
      markNeedsSignIn({ message: describeSessionError(error) })
    }
  }

  const signInWithGoogle = async () => {
    const origin = requireOrigin()
    const { pendingInvite } = getSession()
    const redirectUri = Linking.createURL("auth")
    const { verifier, challenge } = await createPkcePair()
    const expectedState = createState()

    const startUrl = new URL("/auth/mobile/start", origin)
    startUrl.searchParams.set("redirect_uri", redirectUri)
    startUrl.searchParams.set("state", expectedState)
    startUrl.searchParams.set("code_challenge", challenge)
    startUrl.searchParams.set("code_challenge_method", "S256")
    if (pendingInvite) {
      startUrl.searchParams.set("invite", pendingInvite)
    }

    const result = await WebBrowser.openAuthSessionAsync(
      startUrl.toString(),
      redirectUri
    )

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
      throw new Error("Google sign-in failed. Try again.")
    }

    const code = singleParam(params.code)
    if (!code) {
      throw new Error("That sign-in did not return a code. Try again.")
    }

    const token = await exchangeCodeForToken(origin, code, verifier)
    queryClient.clear()
    await persistToken(token)
    markReady()
  }

  return {
    changeServer,
    connect,
    continueLocal,
    retry,
    signInWithGoogle,
    signOut,
  }
}
