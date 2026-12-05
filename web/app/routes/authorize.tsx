import { useState } from "react"
import type { LoaderFunctionArgs } from "react-router"
import { data, redirect, useLoaderData } from "react-router"

import {
  AgentNotice,
  AgentPage,
  ConsentActions,
  ConsentCard,
} from "~/features/agents/consent"
import {
  type AgentRequest,
  loadAuthorizationRequest,
} from "~/features/agents/consent.server"
import { errorMessage } from "~/features/shell/error-message"
import { usePostV1OauthAuthorizationRequestsByRequestIdDecision } from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { getOptionalUser } from "~/lib/auth.server"

export const meta = () => [
  { title: "Connect an agent — ChipIn" },
  { content: "noindex", name: "robots" },
]

// EXPIRED_LINK and FAILED_LINK stand in for every refusal that never reaches a
// consent card: an unknown client, a redirect URI that does not match, a used
// or expired request.
const EXPIRED_LINK =
  "This sign-in link has expired. Start again from your agent."
const FAILED_LINK =
  "This sign-in link did not work. Start again from your agent."

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url)

  if (url.searchParams.has("error")) {
    return data({ message: FAILED_LINK, state: "notice" as const })
  }

  const requestId = url.searchParams.get("request")
  if (!requestId) {
    return data({ message: EXPIRED_LINK, state: "notice" as const })
  }

  const { headers, user } = await getOptionalUser(request)
  if (!user) {
    const returnTo = `${url.pathname}${url.search}`
    throw redirect(`/?return_to=${encodeURIComponent(returnTo)}`, { headers })
  }

  const loaded = await loadAuthorizationRequest(request, requestId)
  for (const cookie of loaded.headers.getSetCookie()) {
    headers.append("Set-Cookie", cookie)
  }

  if (!loaded.request) {
    return data(
      { message: EXPIRED_LINK, state: "notice" as const },
      { headers }
    )
  }

  return data(
    {
      email: user.email ?? user.name,
      request: loaded.request,
      requestId,
      state: "consent" as const,
    },
    { headers }
  )
}

function ConsentDecision({
  email,
  request,
  requestId,
}: {
  email: string
  request: AgentRequest
  requestId: string
}) {
  const decide = usePostV1OauthAuthorizationRequestsByRequestIdDecision()
  const [deciding, setDeciding] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  const submit = async (approve: boolean) => {
    setDeciding(approve)
    setError(null)

    try {
      const response = await decide.mutateAsync({
        data: { approve },
        requestId,
      })
      const body = successData(response.data)
      if (!body) {
        throw new Error("The decision was not saved. Try again.")
      }
      // The client's redirect URI may be a loopback port or a private-use
      // scheme, so the browser leaves the router entirely.
      window.location.assign(body.redirect_to)
    } catch (decideError) {
      setError(errorMessage(decideError))
      setDeciding(null)
    }
  }

  return (
    <>
      <ConsentCard
        actions={
          <ConsentActions
            allowDisabled={deciding !== null}
            denyDisabled={deciding !== null}
            onAllow={() => void submit(true)}
            onDeny={() => void submit(false)}
          />
        }
        email={email}
        request={request}
      />
      {error ? (
        <p className="mt-4 text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}

export default function AuthorizeRoute() {
  const loaded = useLoaderData<typeof loader>()

  if (loaded.state === "notice") {
    return (
      <AgentPage>
        <AgentNotice message={loaded.message} />
      </AgentPage>
    )
  }

  return (
    <AgentPage>
      <ConsentDecision
        email={loaded.email}
        request={loaded.request}
        requestId={loaded.requestId}
      />
    </AgentPage>
  )
}
