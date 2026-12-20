import {
  ABOUT_YOU_BODY,
  ABOUT_YOU_FOOTER,
  ABOUT_YOU_TITLE,
  START_ADD_FRIEND_BODY,
  START_ADD_FRIEND_LABEL,
  START_CREATE_GROUP_BODY,
  START_CREATE_GROUP_LABEL,
  START_LOOK_AROUND_LABEL,
  START_WITH_SOMETHING_TITLE,
} from "@chipin/core/first-run"
import { moderationMessage } from "@chipin/core/moderation"
import { ArrowRight, DoorOpen, UserPlus, UsersRound } from "lucide-react"
import { useCallback, useRef, useState } from "react"
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router"
import {
  data,
  Form,
  Link,
  redirect,
  useFetcher,
  useLoaderData,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router"
import { toast } from "sonner"

import { BrandLogo } from "~/components/brand-mark"
import { Button, buttonVariants } from "~/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import {
  ABOUT_SAVED_PARAM,
  aboutSavedStorageKey,
  appReturnTo,
  MASKED_NAME_NOTICE,
  MASKED_NAME_PARAM,
  profileErrorMessage,
  SETUP_FINISHED_PARAM,
  setupSkippedStorageKey,
  welcomeDestination,
  welcomeIntent,
  welcomeNameError,
  welcomeStep,
} from "~/features/onboarding/welcome"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { reportServerProductEvent } from "~/lib/analytics.server"
import { completeOnboarding } from "~/lib/api.server"
import { isErrorModel } from "~/lib/api-response"
import { getOptionalUser, welcomeSkippedFor } from "~/lib/auth.server"
import type { CurrentPerson } from "~/lib/current-person"
import { writeCurrentPerson } from "~/lib/current-person.server"
import { clearWelcomeSkipped, skipWelcomeFor } from "~/lib/session.server"

type WelcomeData = {
  me: CurrentPerson
  returnTo: string
  standalone: boolean
  step: "about" | "start"
}

type WelcomeActionData =
  | { ok: true; step: "start" }
  | { ok: false; error: string }

const readKey = async (response: Response): Promise<string | undefined> => {
  try {
    const body: unknown = await response.json()
    return isErrorModel(body) ? body.key : undefined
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

  const url = new URL(request.url)
  const standalone = url.searchParams.get("standalone") === "1"

  // A finished or skipped person has nothing to see here, unless the Home
  // card opened About you on its own to finish setting up.
  if (
    !standalone &&
    (!user.needs_onboarding || (await welcomeSkippedFor(request, user)))
  ) {
    throw redirect("/app", { headers })
  }

  return data(
    {
      me: user,
      returnTo: appReturnTo(url.searchParams.get("return_to")),
      standalone,
      step: standalone ? "about" : welcomeStep(url.searchParams.get("step")),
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
    void reportServerProductEvent(request, "onboarding_completed")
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
          error: profileErrorMessage(await readKey(result.response)),
          ok: false,
        },
        { headers, status: result.response.status === 422 ? 422 : 500 }
      )
    }

    const headers = new Headers()
    if (result.sessionCookie) {
      headers.append("Set-Cookie", result.sessionCookie)
    }

    const maskedName = moderationMessage(result.response.headers) !== null
    if (form.get("standalone") === "1") {
      const next = new URLSearchParams({ [SETUP_FINISHED_PARAM]: "1" })
      if (maskedName) {
        next.set(MASKED_NAME_PARAM, "1")
      }
      return redirect(`/app?${next.toString()}`, { headers })
    }

    const next = new URLSearchParams({
      [ABOUT_SAVED_PARAM]: "1",
      return_to: returnTo,
      step: "start",
    })

    if (maskedName) {
      next.set(MASKED_NAME_PARAM, "1")
    }
    return redirect(`/welcome?${next.toString()}`, { headers })
  }

  return redirect(appReturnTo(welcomeDestination(intent, returnTo)), {
    headers: await finishFlow(request),
  })
}

function SkipButton({
  label,
  onClick,
  value = "complete",
}: {
  label: string
  onClick?: () => void
  value?: string
}) {
  return (
    <Button
      className="px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
      name="intent"
      onClick={onClick}
      type="submit"
      value={value}
      variant="ghost"
    >
      {label}
    </Button>
  )
}

function AboutStep({
  me,
  returnTo,
  standalone,
}: {
  me: CurrentPerson
  returnTo: string
  standalone: boolean
}) {
  const fetcher = useFetcher<WelcomeActionData>()
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const pending = fetcher.state !== "idle"
  const nameError = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null

  const noteSkipped = () => {
    try {
      if (window.localStorage.getItem(aboutSavedStorageKey(me.id)) !== "1") {
        window.localStorage.setItem(setupSkippedStorageKey(me.id), "1")
      }
    } catch {
      return
    }
  }

  return (
    <div className="mt-8">
      <h1 className="font-heading font-semibold text-3xl tracking-tight">
        {ABOUT_YOU_TITLE}
      </h1>
      <p className="mt-2 max-w-md text-muted-foreground text-sm">
        {ABOUT_YOU_BODY}
      </p>

      <fetcher.Form className="mt-6 flex max-w-md flex-col gap-5" method="post">
        <input name="return_to" type="hidden" value={returnTo} />
        <input name="standalone" type="hidden" value={standalone ? "1" : ""} />

        <div className="flex flex-col gap-5 rounded-[10px] border border-border bg-card p-5">
          <Field data-invalid={Boolean(nameError)}>
            <FieldLabel htmlFor="welcome-name">Name</FieldLabel>
            <Input
              aria-describedby={
                nameError ? "welcome-name-error" : "welcome-name-hint"
              }
              aria-invalid={Boolean(nameError)}
              autoComplete="name"
              id="welcome-name"
              maxLength={80}
              name="name"
              onChange={(event) => setName(event.target.value)}
              placeholder="Your name"
              value={name}
            />
            {nameError ? (
              <FieldError id="welcome-name-error">{nameError}</FieldError>
            ) : (
              <FieldDescription id="welcome-name-hint">
                Enter your name to continue, or skip this step.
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
          </Field>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={pending} name="intent" type="submit" value="save">
              {pending ? "Saving..." : "Continue"}
              <ArrowRight />
            </Button>
            {standalone ? (
              <Link
                className={buttonVariants({
                  className:
                    "px-0 text-muted-foreground hover:bg-transparent hover:text-foreground",
                  variant: "ghost",
                })}
                to={returnTo}
              >
                Skip
              </Link>
            ) : (
              <SkipButton
                label="Skip"
                onClick={noteSkipped}
                value="skipAbout"
              />
            )}
          </div>
          <p className="text-muted-foreground text-sm">{ABOUT_YOU_FOOTER}</p>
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
      className="flex w-full items-center gap-3 rounded-[10px] border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 max-sm:gap-[8px] max-sm:px-[12px]"
      name="intent"
      type="submit"
      value={value}
    >
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-primary/10 text-primary max-sm:size-[32px]"
        aria-hidden="true"
      >
        <Icon className="size-4 max-sm:size-[16px]" />
      </span>
      <span className="wrap-break-word min-w-0">
        <span className="block font-medium">{label}</span>
        <span className="block text-muted-foreground text-sm">{body}</span>
      </span>
    </button>
  )
}

function StartStep({ meId, returnTo }: { meId: string; returnTo: string }) {
  const navigation = useNavigation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const pending = navigation.state !== "idle"
  const handledSaved = useRef<string | null>(null)
  const applySaved = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) {
        return
      }
      if (searchParams.get(ABOUT_SAVED_PARAM) !== "1") {
        handledSaved.current = null
        return
      }
      const signature = searchParams.toString()
      if (handledSaved.current === signature) {
        return
      }
      handledSaved.current = signature
      try {
        window.localStorage.setItem(aboutSavedStorageKey(meId), "1")
        window.localStorage.removeItem(setupSkippedStorageKey(meId))
      } catch {
        // The save still succeeded when local storage is unavailable.
      }
      const next = new URLSearchParams(searchParams)
      next.delete(ABOUT_SAVED_PARAM)
      if (next.get(MASKED_NAME_PARAM) === "1") {
        toast.info(MASKED_NAME_NOTICE, { id: MASKED_NAME_PARAM })
        next.delete(MASKED_NAME_PARAM)
      }
      void navigate(`?${next.toString()}`, { replace: true })
    },
    [meId, navigate, searchParams]
  )

  return (
    <div className="mt-8" ref={applySaved}>
      <h1 className="wrap-break-word font-heading font-semibold text-3xl tracking-tight max-sm:text-2xl">
        {START_WITH_SOMETHING_TITLE}
      </h1>
      <Form className="mt-6 flex max-w-md flex-col gap-5" method="post">
        <input name="return_to" type="hidden" value={returnTo} />
        <StartChoice
          body={
            returnTo === "/app" ? "Open Home." : "Continue to your destination."
          }
          icon={DoorOpen}
          label={START_LOOK_AROUND_LABEL}
          value="complete"
        />
        <fieldset className="flex min-w-0 flex-col gap-3 border-border border-t pt-4">
          <legend className="sr-only">Create a group or add a friend</legend>
          <p className="text-muted-foreground text-sm">
            Creating a group or adding a friend takes about a minute.
          </p>
          <StartChoice
            body={START_CREATE_GROUP_BODY}
            icon={UsersRound}
            label={START_CREATE_GROUP_LABEL}
            value="group"
          />
          <StartChoice
            body={START_ADD_FRIEND_BODY}
            icon={UserPlus}
            label={START_ADD_FRIEND_LABEL}
            value="friend"
          />
        </fieldset>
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
  const { me, returnTo, standalone, step } = useLoaderData<WelcomeData>()

  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-10 sm:py-12">
        <BrandLogo />

        {step === "start" ? (
          <StartStep meId={me.id} returnTo={returnTo} />
        ) : (
          <AboutStep me={me} returnTo={returnTo} standalone={standalone} />
        )}
      </div>
    </main>
  )
}
