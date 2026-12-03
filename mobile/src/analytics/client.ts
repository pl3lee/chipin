import PostHog from "posthog-react-native"

import type { AnalyticsTarget } from "./target"

let client: PostHog | null = null

// startAnalytics starts the SDK from what the connected server announces. A
// server with analytics off announces nothing, and then nothing is created and
// nothing is sent.
export const startAnalytics = (target: AnalyticsTarget | null): void => {
  if (target === null || client !== null) {
    return
  }

  client = new PostHog(target.token, {
    captureAppLifecycleEvents: true,
    enableSessionReplay: false,
    errorTracking: {
      autocapture: {
        uncaughtExceptions: true,
        unhandledRejections: true,
      },
    },
    host: target.host,
    personProfiles: "identified_only",
  })
}

// identifyAnalytics names the signed-in person by their internal id. It carries
// no name or address, and does nothing until a server has started analytics.
export const identifyAnalytics = (personId: string): void => {
  client?.identify(personId)
}

// resetAnalytics forgets the person on sign-out, so the next sign-in is a new
// person and nobody else's events are attributed to them.
export const resetAnalytics = (): void => {
  client?.reset()
}
