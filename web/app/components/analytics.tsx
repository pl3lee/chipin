import { useEffect } from "react"

import type { AnalyticsTarget } from "~/lib/analytics"

// AnalyticsBoot starts the browser SDK once a page has been rendered, and only
// when the connected server announced a target. Both the SDK and its import are
// browser-only, so the server render never loads it.
export function AnalyticsBoot({
  analytics,
}: {
  analytics: AnalyticsTarget | null
}) {
  useEffect(() => {
    let active = true

    void import("~/lib/analytics-browser").then((client) => {
      if (active) {
        client.startAnalytics(analytics)
      }
    })

    return () => {
      active = false
    }
  }, [analytics])

  return null
}

// AnalyticsIdentify names the signed-in person to analytics and forgets them
// when the shell goes away.
export function AnalyticsIdentify({ personId }: { personId: string }) {
  useEffect(() => {
    let active = true
    let identified = false

    void import("~/lib/analytics-browser").then((client) => {
      if (active) {
        client.identifyAnalytics(personId)
        identified = true
      }
    })

    return () => {
      active = false
      if (identified) {
        void import("~/lib/analytics-browser").then((client) => {
          client.resetAnalytics()
        })
      }
    }
  }, [personId])

  return null
}

// forgetPersonAnalytics resets analytics before a full-page sign-out, which
// unmounts nothing in time to run the identify effect's cleanup.
export const forgetPersonAnalytics = (): void => {
  void import("~/lib/analytics-browser").then((client) => {
    client.resetAnalytics()
  })
}
