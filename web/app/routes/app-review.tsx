import { ArrowLeft, TriangleAlert } from "lucide-react"
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router"
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useNavigation,
} from "react-router"

import { BrandLogo } from "~/components/brand-mark"
import { Alert, AlertDescription } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldSet,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { fetchApi } from "~/lib/api.server"
import { reviewSignInFailure, reviewSignInMessage } from "~/lib/review-sign-in"
import { offersAuthProvider, readServerInfo } from "~/lib/server-info.server"
import { setSessionToken } from "~/lib/session.server"

export const meta = () => [
  { title: "App Review sign-in — ChipIn" },
  { content: "noindex", name: "robots" },
]

export const loader = async (_args: LoaderFunctionArgs) => {
  const serverInfo = await readServerInfo()
  if (!offersAuthProvider(serverInfo, "review")) {
    throw new Response("Not Found", { status: 404 })
  }

  return data({}, { headers: { "Cache-Control": "no-store" } })
}

type ReviewSessionBody = {
  session_token: string
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.formData()
  const email = String(form.get("email") ?? "").trim()
  const password = String(form.get("password") ?? "")
  if (email === "" || password === "") {
    return data({ error: "Enter the email and password." }, { status: 400 })
  }

  const { response } = await fetchApi(request, {
    body: JSON.stringify({ email, password }),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    method: "POST",
    pathname: "/v1/auth/review/session",
  })

  if (!response.ok) {
    return data(
      { error: reviewSignInMessage(reviewSignInFailure(response.status)) },
      { status: response.status }
    )
  }

  let body: ReviewSessionBody
  try {
    body = (await response.json()) as ReviewSessionBody
  } catch {
    return data({ error: reviewSignInMessage("failed") }, { status: 502 })
  }
  if (typeof body.session_token !== "string" || body.session_token === "") {
    return data({ error: reviewSignInMessage("failed") }, { status: 502 })
  }

  const headers = new Headers({
    "Set-Cookie": await setSessionToken(body.session_token),
  })

  return redirect("/app", { headers })
}

export default function AppReviewRoute() {
  const actionData = useActionData<typeof action>()
  const navigation = useNavigation()
  const busy = navigation.state === "submitting"

  return (
    <main className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-start px-4 py-10 sm:justify-center sm:py-12">
        <div className="flex items-center justify-between gap-3">
          <BrandLogo />
          <Link
            className="inline-flex min-h-11 items-center gap-1.5 text-muted-foreground text-sm hover:text-foreground"
            to="/"
          >
            <ArrowLeft className="size-4" />
            Back to sign-in
          </Link>
        </div>

        <h1 className="mt-10 font-heading font-semibold text-2xl tracking-tight">
          App Review sign-in
        </h1>
        <p className="mt-3 text-muted-foreground text-sm leading-relaxed">
          This server has a review account for App Review. Sign in with the
          email and password from App Review Information.
        </p>

        <Form className="mt-8" method="post">
          <FieldSet>
            <Field>
              <FieldLabel htmlFor="review-email">Email</FieldLabel>
              <Input
                autoComplete="username"
                autoFocus
                id="review-email"
                name="email"
                required
                type="email"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="review-password">Password</FieldLabel>
              <Input
                autoComplete="current-password"
                id="review-password"
                name="password"
                required
                type="password"
              />
              <FieldDescription>
                The review account belongs to one person. Nobody else can sign
                in with it.
              </FieldDescription>
            </Field>

            {actionData?.error ? (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertDescription>{actionData.error}</AlertDescription>
              </Alert>
            ) : null}

            <Button className="w-full" disabled={busy} type="submit">
              {busy ? "Signing in..." : "Sign in"}
            </Button>
          </FieldSet>
        </Form>
      </div>
    </main>
  )
}
