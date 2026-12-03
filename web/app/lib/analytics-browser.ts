import posthog from "posthog-js"

import type { AnalyticsTarget } from "~/lib/analytics"

// URL_PROPERTIES never leave the browser. Claim and invite tokens are in the
// path, and the expense search keeps what the person typed in `q`, none of
// which any masking option removes.
const URL_PROPERTIES = [
  "$current_url",
  "$host",
  "$initial_current_url",
  "$initial_pathname",
  "$initial_referrer",
  "$initial_referring_domain",
  "$pathname",
  "$prev_pageview_pathname",
  "$prev_pageview_url",
  "$referrer",
  "$referring_domain",
  "$session_entry_pathname",
  "$session_entry_referrer",
  "$session_entry_url",
] as const

let client: ReturnType<typeof posthog.init> | null = null
let clientKey = ""
let clientCount = 0

// startAnalytics starts the browser SDK from what the connected server
// announces. A server with analytics off announces nothing, and then nothing is
// loaded and nothing is sent. Another server, or the same one with analytics
// off, stops the client that was running.
export const startAnalytics = (target: AnalyticsTarget | null): void => {
  if (target === null) {
    stopAnalytics()
    return
  }

  const key = `${target.posthogHost} ${target.posthogToken}`
  if (client !== null && clientKey === key) {
    return
  }
  stopAnalytics()

  clientCount += 1
  client = posthog.init(
    target.posthogToken,
    {
      api_host: target.posthogHost,
      autocapture: false,
      before_send: (event) => {
        for (const name of URL_PROPERTIES) {
          delete event.properties?.[name]
        }
        return event
      },
      capture_dead_clicks: false,
      capture_exceptions: true,
      capture_pageleave: false,
      capture_pageview: false,
      capture_performance: false,
      disable_conversations: true,
      // The features above ship as separate PostHog scripts, and this app wants
      // none of them: events, identify and exceptions only.
      disable_external_dependency_loading: true,
      disable_product_tours: true,
      disable_session_recording: true,
      disable_surveys: true,
      enable_heatmaps: false,
      mask_all_element_attributes: true,
      mask_all_text: true,
      person_profiles: "identified_only",
    },
    `chipin_${clientCount}`
  )
  clientKey = key
}

const stopAnalytics = (): void => {
  if (client === null) {
    return
  }

  client.reset()
  void client.shutdown()
  client = null
  clientKey = ""
}

// identifyAnalytics names the signed-in person by their internal id. It carries
// no name or address, and does nothing until a server has started analytics.
export const identifyAnalytics = (personId: string): void => {
  client?.identify(personId)
}

// resetAnalytics forgets the person, so the next sign-in is a new person and
// nobody else's events are attributed to them.
export const resetAnalytics = (): void => {
  client?.reset()
}
