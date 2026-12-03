import PostHog from "posthog-react-native"

import type { AnalyticsTarget } from "./target"

let client: PostHog | null = null
let clientKey = ""
let optedOut = false

// startAnalytics starts the SDK from what the connected server announces. A
// server with analytics off announces nothing, and then nothing is created and
// nothing is sent. Pointing the app at another server, or at one with analytics
// off, stops the previous SDK so no report reaches the old project.
export const startAnalytics = (target: AnalyticsTarget | null): void => {
  if (target === null) {
    stopAnalytics()
    return
  }

  const key = `${target.host} ${target.token}`
  if (client !== null && clientKey === key) {
    return
  }
  stopAnalytics()
  clientKey = key

  client = new PostHog(target.token, {
    captureAppLifecycleEvents: false,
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

  if (optedOut) {
    optedOut = false
    void client.optIn()
  }
}

// stopAnalytics turns capture off and clears the person, so the previous
// server's project stops receiving reports from this app.
const stopAnalytics = (): void => {
  if (client === null) {
    return
  }

  client.reset()
  void client.optOut()
  optedOut = true
  client = null
  clientKey = ""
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
