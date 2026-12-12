import { ArrowRight, DoorOpen, UserPlus, UsersRound } from "lucide-react"
import { useState } from "react"
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router"
import {
  data,
  Form,
  redirect,
  useFetcher,
  useLoaderData,
  useNavigation,
} from "react-router"

import { Button } from "~/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import {
  appReturnTo,
  welcomeDestination,
  welcomeIntent,
  welcomeNameError,
  welcomeStep,
} from "~/features/onboarding/welcome"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { completeOnboarding } from "~/lib/api.server"
import { getOptionalUser, welcomeSkippedFor } from "~/lib/auth.server"
import type { CurrentPerson } from "~/lib/current-person"
import { writeCurrentPerson } from "~/lib/current-person.server"
import { clearWelcomeSkipped, skipWelcomeFor } from "~/lib/session.server"

type WelcomeData = {
  me: CurrentPerson
  returnTo: string
  step: "about" | "start"
}

type WelcomeActionData =
  | { ok: true; step: "start" }
  | { ok: false; error: string }

const profileErrorMessage = (detail: string | undefined): string => {
  if (detail === "default_currency must be three uppercase letters") {
    return "Choose a currency from the list."
  }

  if (detail === "name must be between 1 and 80 characters") {
    return "Enter a name between 1 and 80 characters."
  }

  return "Your details were not saved. Try again."
}

const readDetail = async (response: Response): Promise<string | undefined> => {
  try {
    const body = (await response.json()) as { detail?: unknown }
    return typeof body.detail === "string" ? body.detail : undefined
  } catch {
    return undefined
  }
}

export const meta = () => [
  { title: "Get started — ChipIn" },
  { content: "noindex", name: "robots" },
]

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { headers, user } = await getOptionalUser(request)

  if (!user) {
    throw redirect("/", { headers })
  }

  // A finished or skipped person has nothing to see here.
  if (!user.needs_onboarding || (await welcomeSkippedFor(request, user))) {
    throw redirect("/app", { headers })
  }

  const url = new URL(request.url)

  return data(
    {
      me: user,
      returnTo: appReturnTo(url.searchParams.get("return_to")),
      step: welcomeStep(url.searchParams.get("step")),
    } satisfies WelcomeData,
    { headers }
  )
}

// finishFlow completes the flow and settles the skipped cookie: cleared once the
// server has it, and set for this person when it does not.
const finishFlow = async (request: Request) => {
  const result = await completeOnboarding(request)
  const headers = new Headers()
  if (result.sessionCookie) {
    headers.append("Set-Cookie", result.sessionCookie)
  }

  if (result.ok) {
    headers.append("Set-Cookie", await clearWelcomeSkipped())
    return headers
  }

  const lookup = await getOptionalUser(request)
  if (lookup.user) {
    headers.append("Set-Cookie", await skipWelcomeFor(lookup.user.id))
  }
  for (const cookie of lookup.headers.getSetCookie()) {
    headers.append("Set-Cookie", cookie)
  }

  return headers
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.formData()
  const intent = welcomeIntent(form.get("intent"))
  const returnTo = appReturnTo(form.get("return_to"))

  if (intent === null) {
    throw new Response("Unknown form", { status: 400 })
  }

  if (intent === "save") {
    const name = String(form.get("name") ?? "")
    const nameError = welcomeNameError(name)
    if (nameError) {
      return data<WelcomeActionData>(
        { error: nameError, ok: false },
        { status: 422 }
      )
    }

    const result = await writeCurrentPerson(request, {
      default_currency: String(form.get("default_currency") ?? ""),
      name: name.trim(),
    })

    if (!result.ok) {
      const headers = new Headers()
      if (result.sessionCookie) {
        headers.append("Set-Cookie", result.sessionCookie)
      }

      return data<WelcomeActionData>(
        {
          error: profileErrorMessage(await readDetail(result.response)),
          ok: false,
        },
        { headers, status: result.response.status === 422 ? 422 : 500 }
      )
    }

    const headers = new Headers()
    if (result.sessionCookie) {
      headers.append("Set-Cookie", result.sessionCookie)
    }

    const next = new URLSearchParams({ return_to: returnTo, step: "start" })

    return redirect(`/welcome?${next.toString()}`, { headers })
  }

  return redirect(appReturnTo(welcomeDestination(intent, returnTo)), {
    headers: await finishFlow(request),
  })
}

function SkipButton({ label }: { label: string }) {
  return (
    <Button
      className="text-muted-foreground"
      name="intent"
      type="submit"
      value="complete"
      variant="ghost"
    >
      {label}
    </Button>
  )
}

function AboutStep({ me, returnTo }: { me: CurrentPerson; returnTo: string }) {
  const fetcher = useFetcher<WelcomeActionData>()
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const pending = fetcher.state !== "idle"
  const nameError = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null

  return (
    <div className="mt-8">
      <h1 className="font-heading font-semibold text-3xl tracking-tight">
        About you
      </h1>
      <p className="mt-2 text-muted-foreground text-sm">
        The name on your expenses, and the currency new groups and expenses
        start in.
      </p>

      <fetcher.Form className="mt-6 flex max-w-md flex-col gap-5" method="post">
        <input name="return_to" type="hidden" value={returnTo} />

        <Field data-invalid={Boolean(nameError)}>
          <FieldLabel htmlFor="welcome-name">Name</FieldLabel>
          <Input
            aria-invalid={Boolean(nameError)}
            autoComplete="name"
            id="welcome-name"
            maxLength={80}
            name="name"
            onChange={(event) => setName(event.target.value)}
            value={name}
          />
          {nameError ? (
            <p className="text-destructive text-sm" role="alert">
              {nameError}
            </p>
          ) : (
            <FieldDescription>
              Everyone you share expenses with sees this name.
            </FieldDescription>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="welcome-currency">Default currency</FieldLabel>
          <CurrencyCombobox
            disabled={pending}
            onChange={setCurrency}
            value={currency}
          />
          <input name="default_currency" type="hidden" value={currency} />
          <FieldDescription>
            You can change both later in Settings.
          </FieldDescription>
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={pending} name="intent" type="submit" value="save">
            {pending ? "Saving..." : "Continue"}
            <ArrowRight />
          </Button>
          <SkipButton label="Skip" />
        </div>
      </fetcher.Form>
    </div>
  )
}

function StartChoice({
  body,
  icon: Icon,
  label,
  value,
}: {
  body: string
  icon: typeof UsersRound
  label: string
  value: string
}) {
  return (
    <button
      className="flex w-full items-center gap-3 rounded-[10px] border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      name="intent"
      type="submit"
      value={value}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        <span className="block text-muted-foreground text-sm">{body}</span>
      </span>
    </button>
  )
}

function StartStep({ returnTo }: { returnTo: string }) {
  const navigation = useNavigation()
  const pending = navigation.state !== "idle"

  return (
    <div className="mt-8">
      <h1 className="font-heading font-semibold text-3xl tracking-tight">
        Start with something
      </h1>
      <p className="mt-2 text-muted-foreground text-sm">
        Both take a minute. You can do the other one from the app at any time.
      </p>

      <Form className="mt-6 flex max-w-md flex-col gap-3" method="post">
        <input name="return_to" type="hidden" value={returnTo} />
        <StartChoice
          body="A household, a trip, or a couple."
          icon={UsersRound}
          label="Create a group"
          value="group"
        />
        <StartChoice
          body="Add someone you split costs with."
          icon={UserPlus}
          label="Add a friend"
          value="friend"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button
            name="intent"
            type="submit"
            value="complete"
            variant="secondary"
          >
            <DoorOpen />
            Look around
          </Button>
          <SkipButton label="Skip" />
        </div>
        {pending ? (
          <p className="text-muted-foreground text-sm" role="status">
            Opening ChipIn...
          </p>
        ) : null}
      </Form>
    </div>
  )
}

export default function WelcomeRoute() {
  const { me, returnTo, step } = useLoaderData<WelcomeData>()

  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto w-full max-w-xl px-4 py-10 sm:py-16">
        <span className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-[9px] bg-primary font-heading font-semibold text-primary-foreground">
            C
          </span>
          <span className="font-heading font-semibold text-[1.35rem] tracking-tight">
            ChipIn
          </span>
        </span>

        {step === "start" ? (
          <StartStep returnTo={returnTo} />
        ) : (
          <AboutStep me={me} returnTo={returnTo} />
        )}
      </div>
    </main>
  )
}
