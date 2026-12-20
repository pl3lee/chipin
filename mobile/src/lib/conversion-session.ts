import { useSyncExternalStore } from "react"
import { getSession, subscribeSession } from "@/session/store"
import { createConversionSessionTracker } from "./conversion"

const tracker = createConversionSessionTracker(getSession())
subscribeSession(() => tracker.update(getSession()))

export const getConversionSession = tracker.current

export const useConversionSession = () =>
  useSyncExternalStore(
    subscribeSession,
    getConversionSession,
    getConversionSession
  )
