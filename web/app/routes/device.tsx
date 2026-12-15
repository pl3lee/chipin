import type { DeviceRequestResponseBody } from "@chipin/core/generated/model"
import { CheckCircle2, ShieldAlert, TriangleAlert } from "lucide-react"
import { useState } from "react"
import type { LoaderFunctionArgs } from "react-router"
import { data, redirect, useLoaderData } from "react-router"
import { Alert, AlertDescription } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "~/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import {
  AgentPage,
  ConsentActions,
  ConsentCard,
} from "~/features/agents/consent"
import type { AgentRequest } from "~/features/agents/consent.server"
import {
  formatUserCode,
  isCompleteUserCode,
  USER_CODE_PLACEHOLDER,
} from "~/features/agents/user-code"
import { errorMessage } from "~/features/shell/error-message"
import {
  getV1OauthDeviceRequestsByUserCode,
  postV1OauthDeviceRequestsUserCodeDecision,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { getOptionalUser } from "~/lib/auth.server"
import { ApiError } from "~/lib/orval-fetch"

export const meta = () => [
  { title: "Approve a device — ChipIn" },
  { content: "noindex", name: "robots" },
]

const WRONG_CODE =
  "That code is wrong or expired. Check the code your agent shows."
const ENTER_CODE = "Enter the code your agent shows."

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url)
  const { headers, user } = await getOptionalUser(request)

  if (!user) {
    const returnTo = `${url.pathname}${url.search}`
    throw redirect(`/?return_to=${encodeURIComponent(returnTo)}`, { headers })
  }

  return data(
    { initialCode: formatUserCode(url.searchParams.get("user_code") ?? "") },
    { headers }
  )
}

type Step =
  | { kind: "code" }
  | { kind: "consent"; request: DeviceRequestResponseBody }
  | { kind: "result"; approved: boolean; clientName: string }

export default function DeviceRoute() {
  const { initialCode } = useLoaderData<typeof loader>()
  const [code, setCode] = useState(initialCode)
  const [step, setStep] = useState<Step>({ kind: "code" })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const lookUp = async () => {
    if (!isCompleteUserCode(code)) {
      setError(ENTER_CODE)
      return
    }

    setBusy(true)
    setError(null)

    try {
      const response = await getV1OauthDeviceRequestsByUserCode(code)
      const body = successData(response.data)
      if (!body) {
        throw new Error(WRONG_CODE)
      }
      setStep({ kind: "consent", request: body })
    } catch {
      setError(WRONG_CODE)
    } finally {
      setBusy(false)
    }
  }

  const decide = async (
    request: DeviceRequestResponseBody,
    approve: boolean
  ) => {
    setBusy(true)
    setError(null)

    try {
      await postV1OauthDeviceRequestsUserCodeDecision(request.user_code, {
        approve,
      })
      setStep({
        approved: approve,
        clientName: request.client.name,
        kind: "result",
      })
    } catch (decideError) {
      if (decideError instanceof ApiError && decideError.status === 404) {
        setStep({ kind: "code" })
        setError(WRONG_CODE)
      } else {
        setError(errorMessage(decideError))
      }
    } finally {
      setBusy(false)
    }
  }

  if (step.kind === "result") {
    return (
      <AgentPage>
        <Card>
          <CardHeader>
            <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              {step.approved ? (
                <CheckCircle2 className="size-5" />
              ) : (
                <ShieldAlert className="size-5" />
              )}
            </span>
            <h1 className="font-heading font-semibold text-xl tracking-tight">
              {step.approved
                ? `${step.clientName} is connected.`
                : "Access denied."}
            </h1>
            {step.approved ? (
              <CardDescription>You can go back to it.</CardDescription>
            ) : null}
          </CardHeader>
        </Card>
      </AgentPage>
    )
  }

  if (step.kind === "consent") {
    const request: AgentRequest = {
      client: step.request.client,
      scopes: step.request.scopes ?? [],
    }

    return (
      <AgentPage>
        <ConsentCard
          actions={
            <ConsentActions
              allowDisabled={busy}
              denyDisabled={busy}
              onAllow={() => void decide(step.request, true)}
              onDeny={() => void decide(step.request, false)}
            />
          }
          request={request}
        />
        {error ? (
          <Alert className="mt-4" variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </AgentPage>
    )
  }

  return (
    <AgentPage>
      <Card>
        <CardHeader>
          <h1 className="font-heading font-semibold text-xl tracking-tight">
            Approve a device
          </h1>
          <CardDescription>
            Enter the code your agent shows to let it use your account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              void lookUp()
            }}
          >
            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor="device-code">Code</FieldLabel>
              <Input
                aria-invalid={Boolean(error)}
                autoCapitalize="characters"
                autoComplete="one-time-code"
                autoCorrect="off"
                autoFocus
                className="font-mono uppercase tracking-[0.2em]"
                id="device-code"
                inputMode="text"
                maxLength={USER_CODE_PLACEHOLDER.length}
                onChange={(event) =>
                  setCode(formatUserCode(event.target.value))
                }
                placeholder={USER_CODE_PLACEHOLDER}
                spellCheck={false}
                value={code}
              />
              {error ? (
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : (
                <FieldDescription>
                  The code is eight characters, with a dash in the middle.
                </FieldDescription>
              )}
            </Field>
            <Button className="mt-5" disabled={busy} type="submit">
              {busy ? "Looking up..." : "Continue"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </AgentPage>
  )
}
