import { PostHog } from "posthog-node"

import type { AnalyticsTarget } from "~/lib/analytics"
import { SERVER_DISTINCT_ID } from "~/lib/analytics"
import { readServerInfo } from "~/lib/server-info.server"

const clients = new Map<string, PostHog>()

// serverClient keeps one client per project: a client owns a queue and a flush
// timer, and one per error would leak both.
const serverClient = (target: AnalyticsTarget): PostHog => {
  const key = `${target.posthogHost}:${target.posthogToken}`
  const existing = clients.get(key)
  if (existing !== undefined) {
    return existing
  }

  const client = new PostHog(target.posthogToken, {
    flushAt: 1,
    host: target.posthogHost,
  })
  clients.set(key, client)

  return client
}

// captureServerError reports an error thrown while the server renders a loader,
// an action or the document. It reads the target from the API each time, so a
// server with analytics off reports nothing.
export const captureServerError = async (
  error: unknown,
  request: Request
): Promise<void> => {
  try {
    const { analytics } = await readServerInfo()
    if (analytics === null) {
      return
    }

    serverClient(analytics).captureException(error, {
      distinctId: SERVER_DISTINCT_ID,
      // No path: an invite or claim link carries its credential in it.
      properties: { http_method: request.method },
    })
  } catch {
    // Reporting an error must never replace it with another one.
  }
}
