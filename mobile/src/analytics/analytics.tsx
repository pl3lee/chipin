import { useEffect } from "react"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useSession } from "@/session/use-session"

import { identifyAnalytics, resetAnalytics, startAnalytics } from "./client"

// Analytics starts PostHog from what the connected server announces, names the
// signed-in person by their internal id and forgets them on sign-out. A server
// that announces nothing starts nothing.
export function Analytics() {
  const session = useSession()
  const meQuery = useGetV1Me({
    query: {
      enabled: session.token !== null && session.analytics !== null,
      retry: false,
    },
  })
  const personId = successData(meQuery.data?.data)?.id

  useEffect(() => {
    startAnalytics(session.analytics)
  }, [session.analytics])

  useEffect(() => {
    if (session.token === null) {
      resetAnalytics()
      return
    }
    if (personId !== undefined && personId !== "") {
      identifyAnalytics(personId)
    }
    // The target is a dependency too: when analytics arrives or changes after
    // /v1/me resolved, the person is identified on the client that just started.
  }, [personId, session.token])

  return null
}
