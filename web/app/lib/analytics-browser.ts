import posthog from "posthog-js"

import type { AnalyticsTarget } from "~/lib/analytics"

let started = false

// startAnalytics starts the browser SDK from what the connected server
// announces. A server with analytics off announces nothing, and then nothing is
// loaded and nothing is sent.
export const startAnalytics = (target: AnalyticsTarget | null): void => {
  if (target === null || started) {
    return
  }

  posthog.init(target.posthogToken, {
    api_host: target.posthogHost,
    autocapture: false,
    capture_exceptions: true,
    disable_session_recording: true,
    mask_all_element_attributes: true,
    mask_all_text: true,
    person_profiles: "identified_only",
  })
  started = true
}

// identifyAnalytics names the signed-in person by their internal id. It carries
// no name or address, and does nothing until a server has started analytics.
export const identifyAnalytics = (personId: string): void => {
  if (!started) {
    return
  }

  posthog.identify(personId)
}

// resetAnalytics forgets the person, so the next sign-in is a new person and
// nobody else's events are attributed to them.
export const resetAnalytics = (): void => {
  if (!started) {
    return
  }

  posthog.reset()
}
