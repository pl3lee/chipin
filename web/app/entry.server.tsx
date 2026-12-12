import { PassThrough } from "node:stream"

import { createReadableStreamFromReadable } from "@react-router/node"
import { isbot } from "isbot"
import type { RenderToPipeableStreamOptions } from "react-dom/server"
import { renderToPipeableStream } from "react-dom/server"
import type { AppLoadContext, EntryContext } from "react-router"
import { isRouteErrorResponse, ServerRouter } from "react-router"

import { captureServerError } from "~/lib/analytics.server"

export const streamTimeout = 5_000

// isServerFault separates a crash from an answer the app owed the caller.
// React Router sends every route error here, and a path that matches no route is
// one of them: a bot asking for /wp-admin/install.php gets a 404, not a fault.
const isServerFault = (error: unknown): boolean =>
  !isRouteErrorResponse(error) || error.status >= 500

// handleError logs an error thrown while the server renders a loader, an action
// or the document, and reports it to PostHog. Exporting it replaces the
// framework's own log, so the log stays here for servers with analytics off.
// Two kinds of report stay out of both: a route error answered with a 4xx, which
// is a normal answer that bot scans repeat all day, and an error left behind by a
// caller that went away, which renders nothing. The report is fire-and-forget:
// the response is already being written, and a slow PostHog must not delay it.
export function handleError(
  error: unknown,
  { request }: { request: Request }
): void {
  if (!isServerFault(error) || request.signal.aborted) {
    return
  }
  console.error(error)
  void captureServerError(error, request)
}

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: AppLoadContext
) {
  // https://httpwg.org/specs/rfc9110.html#HEAD
  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, {
      headers: responseHeaders,
      status: responseStatusCode,
    })
  }

  return new Promise((resolve, reject) => {
    let shellRendered = false
    const userAgent = request.headers.get("user-agent")

    // Ensure requests from bots and SPA Mode renders wait for all content to load before responding
    // https://react.dev/reference/react-dom/server/renderToPipeableStream#waiting-for-all-content-to-load-for-crawlers-and-static-generation
    const readyOption: keyof RenderToPipeableStreamOptions =
      (userAgent && isbot(userAgent)) || routerContext.isSpaMode
        ? "onAllReady"
        : "onShellReady"

    // Abort the rendering stream after the streamTimeout so it has time to
    // flush down the rejected boundaries
    let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(
      () => abort(),
      streamTimeout + 1000
    )

    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} />,
      {
        [readyOption]() {
          shellRendered = true
          const body = new PassThrough({
            final(callback) {
              // Clear the timeout to prevent retaining the closure and memory leak
              clearTimeout(timeoutId)
              timeoutId = undefined
              callback()
            },
          })
          const stream = createReadableStreamFromReadable(body)

          responseHeaders.set("Content-Type", "text/html")

          pipe(body)

          resolve(
            new Response(stream, {
              headers: responseHeaders,
              status: responseStatusCode,
            })
          )
        },
        onShellError(error: unknown) {
          reject(error)
        },
        onError(error: unknown) {
          responseStatusCode = 500
          // Log streaming rendering errors from inside the shell. Don't log
          // errors encountered during initial shell rendering since they'll
          // reject and get logged in handleDocumentRequest.
          if (shellRendered) {
            console.error(error)
            void captureServerError(error, request)
          }
        },
      }
    )
  })
}
