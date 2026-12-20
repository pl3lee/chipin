import { resetExpenseComments } from "@chipin/core/comments"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ThemeProvider } from "next-themes"
import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useRouteLoaderData,
} from "react-router"

import type { Route } from "./+types/root"
import { AnalyticsBoot } from "./components/analytics"
import { Toaster } from "./components/ui/sonner"
import { TooltipProvider } from "./components/ui/tooltip"
import { readServerInfo } from "./lib/server-info.server"
import { handleClientError } from "./lib/telemetry-relay"
import "./app.css"

export const loader = async () => ({
  telemetry: (await readServerInfo()).telemetry,
})

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
        <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 30_000,
      },
    },
  })

function AppProviders({
  children,
  queryClient,
}: {
  children: ReactNode
  queryClient: QueryClient
}) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      disableTransitionOnChange
      enableSystem
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          {children}
          <Toaster closeButton position="bottom-right" richColors />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

export default function App() {
  const { telemetry } = useLoaderData<typeof loader>()
  const sessionId =
    useRouteLoaderData<{ me: { id: string } }>("routes/app-layout")?.me.id ??
    "signed-out"
  // Each signed-in account gets its own query cache and comment write window.
  const [session, setSession] = useState(() => ({
    id: sessionId,
    queryClient: createQueryClient(),
  }))
  const previousClient = useRef(session.queryClient)

  useLayoutEffect(() => {
    const previous = previousClient.current
    if (previous === session.queryClient) {
      return
    }
    previousClient.current = session.queryClient
    previous.clear()
    resetExpenseComments(previous)
  }, [session.queryClient])

  if (session.id !== sessionId) {
    setSession({ id: sessionId, queryClient: createQueryClient() })
    return null
  }

  return (
    <AppProviders key={session.id} queryClient={session.queryClient}>
      <AnalyticsBoot telemetry={telemetry} />
      <Outlet />
    </AppProviders>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const reported = useRef<unknown>(null)
  const report = useCallback(
    (node: HTMLElement | null) => {
      if (
        node === null ||
        reported.current === error ||
        (isRouteErrorResponse(error) && error.status < 500)
      ) {
        return
      }
      reported.current = error
      handleClientError(error)
    },
    [error]
  )
  let message = "Oops!"
  let details = "An unexpected error occurred."
  let stack: string | undefined

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "404" : "Error"
    details =
      error.status === 404
        ? "The requested page could not be found."
        : error.statusText || details
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message
    stack = error.stack
  }

  return (
    <main
      className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-3 px-6"
      ref={report}
    >
      <p className="font-mono text-muted-foreground text-xs uppercase tracking-[0.2em]">
        {message}
      </p>
      <h1 className="font-heading font-semibold text-3xl">
        Something went sideways
      </h1>
      <p className="text-muted-foreground">{details}</p>
      {stack && (
        <pre className="w-full overflow-x-auto rounded-lg border border-border bg-card p-4 text-xs">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  )
}
