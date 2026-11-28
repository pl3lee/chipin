import { useSyncExternalStore } from "react"

import { getSession, subscribeSession } from "./store"

export const useSession = () =>
  useSyncExternalStore(subscribeSession, getSession, getSession)
