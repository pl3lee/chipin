import { resetExpenseComments } from "@chipin/core/comments"

import { queryClient } from "@/api/query-client"
import { DELETED_ACCOUNT_NOTICE } from "@/lib/account-delete"
import {
  forgetPushDevice,
  removePushDevice,
} from "@/notifications/push-devices"
import { stopTelemetry } from "@/telemetry/client"

import type { Discovery } from "./api"
import { requestLogout } from "./api"
import { registerExpiredSessionHandler } from "./expiry"
import {
  adoptServer,
  clearPendingPushPath,
  clearServer,
  clearToken,
  getSession,
  hydrateSession,
  markAccountDeleted,
  markNeedsSignIn,
  markReady,
  persistSessionToken,
} from "./store"

export type SessionEndReason =
  | "sign-out"
  | "server-change"
  | "account-deleted"
  | "expired"

export type SessionServer = {
  discovery: Discovery
  origin: string
}

const clearSessionCache = (): void => {
  queryClient.clear()
  resetExpenseComments(queryClient)
}

/**
 * Starts a signed-in session. Pass the server when the token arrives for a
 * server the app has not adopted yet: the switch and the token then land in one
 * state change, so no sign-in screen shows in between.
 */
export const beginSession = async (
  token: string,
  onServer?: SessionServer
): Promise<void> => {
  clearSessionCache()
  if (onServer) {
    await adoptServer(onServer.origin, onServer.discovery, token)
    return
  }
  await persistSessionToken(token)
  markReady()
}

// Called before the local token goes: the server only knows this phone while
// the session is still valid.
const leaveCurrentServer = async (): Promise<void> => {
  const { origin, token } = getSession()
  await removePushDevice()
  if (origin && token) {
    await requestLogout(origin, token)
  }
}

const tearDown = async (reason: SessionEndReason): Promise<void> => {
  // stopTelemetry already ran synchronously in endSession, before this
  // teardown's first awaited server work.
  switch (reason) {
    case "sign-out":
      await leaveCurrentServer()
      await clearPendingPushPath()
      await clearToken()
      markNeedsSignIn()
      break
    case "server-change":
      await leaveCurrentServer()
      await clearServer()
      break
    case "account-deleted":
      // The deletion removed this phone's rows on the server as part of the
      // account, and the token it left behind cannot ask for anything.
      await forgetPushDevice()
      await markAccountDeleted(DELETED_ACCOUNT_NOTICE)
      break
    case "expired":
      // The token is already dead, so the server-side registration cannot be
      // removed: only the local record of it goes.
      await forgetPushDevice()
      await clearToken()
      markNeedsSignIn()
      break
    default: {
      const unhandled: never = reason
      throw new Error(`Unhandled session end reason: ${unhandled}`)
    }
  }
  clearSessionCache()
}

let running: Promise<void> | null = null

/**
 * Ends the session for the given reason: this phone's push registration, the
 * server logout the reason calls for, the stored token or server, the query
 * cache and the phase. An "expired" call that arrives while a teardown runs is
 * dropped, so a 401 raised by the teardown's own requests cannot start it over,
 * while any other reason waits for that teardown and then ends the session in
 * its own phase.
 */
export const endSession = async (reason: SessionEndReason): Promise<void> => {
  stopTelemetry()
  if (reason === "expired" && running !== null) {
    return
  }
  while (running !== null) {
    // A teardown that failed must not stop the next one from running.
    await running.catch(() => undefined)
  }
  const teardown = tearDown(reason)
  running = teardown
  try {
    await teardown
  } finally {
    if (running === teardown) {
      running = null
    }
  }
}

/**
 * Wires the app's session runtime once at startup: the API's 401 path ends the
 * session here, and the stored session hydrates before the first request.
 */
export const startSessionLifecycle = (): void => {
  registerExpiredSessionHandler(() => endSession("expired"))
  void hydrateSession()
}
