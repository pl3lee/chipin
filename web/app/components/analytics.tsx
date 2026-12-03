import { useEffect } from "react"
import { useRouteLoaderData } from "react-router"
import type { AnalyticsTarget } from "~/lib/analytics"
import type { Route } from "../+types/root"

// loadedAnalytics records that this tab imported the browser SDK, so a target
// that later turns null can stop it without loading it for servers that never
// had analytics on.
let loadedAnalytics = false

// AnalyticsBoot starts the browser SDK once a page has been rendered, and only
// when the connected server announced a target. Both the SDK and its import are
// browser-only, so the server render never loads it.
export function AnalyticsBoot({
  analytics,
}: {
  analytics: AnalyticsTarget | null
}) {
  useEffect(() => {
    if (analytics === null) {
      if (loadedAnalytics) {
        void import("~/lib/analytics-browser").then((client) => {
          client.startAnalytics(null)
        })
      }
      return
    }

    let active = true

    void import("~/lib/analytics-browser").then((client) => {
      loadedAnalytics = true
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
  const analytics = useServerAnalytics()

  useEffect(() => {
    if (analytics === null) {
      return
    }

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
  }, [analytics, personId])

  return null
}

// useServerAnalytics is the target the root loader read from GET /v1/server.
const useServerAnalytics = (): AnalyticsTarget | null =>
  useRouteLoaderData<Route.ComponentProps["loaderData"]>("root")?.analytics ??
  null

// forgetPersonAnalytics resets analytics before a full-page sign-out, which
// unmounts nothing in time to run the identify effect's cleanup.
export const forgetPersonAnalytics = (): void => {
  void import("~/lib/analytics-browser").then((client) => {
    client.resetAnalytics()
  })
}
