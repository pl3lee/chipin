import { TriangleAlert } from "lucide-react"
import { useState } from "react"
import type { LoaderFunctionArgs } from "react-router"
import { data, redirect, useLoaderData } from "react-router"

import { Alert, AlertDescription } from "~/components/ui/alert"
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

const EXPIRED_LINK =
  "This sign-in link has expired. Start again from your agent."
const FAILED_LINK =
  "This sign-in link did not work. Start again from your agent."
const MISSING_LINK =
  "This sign-in link is missing. Start again from your agent."
const UNUSABLE_LINK =
  "This sign-in link cannot be used. Start again from your agent."
const UNKNOWN_CLIENT =
  "This agent is not registered on this ChipIn server. Start again from your agent."
const INVALID_LINK =
  "This agent is not registered on this ChipIn server, or the sign-in link is not valid. Start again from your agent."

const noticeForError = (code: string | null): string => {
  switch (code) {
    case "invalid_client":
      return UNKNOWN_CLIENT
    case "invalid_request":
      return INVALID_LINK
    case "unsupported_response_type":
      return "This agent asked for a sign-in type ChipIn does not offer. Start again from your agent."
    case "invalid_scope":
      return "This agent asked for access ChipIn does not offer. Start again from your agent."
    case "invalid_target":
      return "This agent asked to connect to another server. Start again from your agent."
    case "unauthorized_client":
      return "This agent cannot sign in with a link. Start again from your agent."
    case "access_denied":
      return "You declined to connect this agent. Start again from your agent."
    case "server_error":
      return "ChipIn could not start this sign-in. Start again from your agent."
    default:
      return FAILED_LINK
  }
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url)

  if (url.searchParams.has("error")) {
    return data({
      message: noticeForError(url.searchParams.get("error")),
      state: "notice" as const,
    })
  }

  const requestId = url.searchParams.get("request")
  if (!requestId) {
    const hasLinkParams = [...url.searchParams.keys()].length > 0
    return data({
      message: hasLinkParams ? UNUSABLE_LINK : MISSING_LINK,
      state: "notice" as const,
    })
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
        <Alert className="mt-4" variant="destructive">
          <TriangleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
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
