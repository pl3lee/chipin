import {
  DISCARD_PROFILE_CONFIRM,
  DISCARD_PROFILE_DESCRIPTION,
  DISCARD_PROFILE_KEEP_EDITING,
  DISCARD_PROFILE_TITLE,
} from "@chipin/core/profile-discard"
import type { Telemetry } from "@chipin/core/telemetry"
import { TriangleAlert, UserRound } from "lucide-react"
import { useEffect, useState } from "react"
import { useBlocker } from "react-router"
import { toast } from "sonner"
import { Alert, AlertDescription } from "~/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader } from "~/components/ui/card"
import { Field, FieldError, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { ReplayConsentSection } from "~/features/settings/replay-consent-section"
import { SettingsSectionHeader } from "~/features/settings/section-header"
import { errorMessage } from "~/features/shell/error-message"
import {
  type CurrentPerson,
  useUpdateCurrentPerson,
} from "~/lib/current-person"

export type ProfileTabProps = {
  me: CurrentPerson
  telemetry?: Telemetry | null
}

const validateName = (name: string) => {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    return "Enter your name."
  }
  if (trimmed.length > 80) {
    return "Keep your name under 80 characters."
  }
  return null
}

export function ProfileTab({ me, telemetry = null }: ProfileTabProps) {
  const updateCurrentPerson = useUpdateCurrentPerson()
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)

  useEffect(() => {
    setName(me.name)
    setCurrency(me.default_currency)
  }, [me.default_currency, me.name])

  const isDirty = name.trim() !== me.name || currency !== me.default_currency

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!isDirty) {
      return false
    }
    if (currentLocation.pathname !== nextLocation.pathname) {
      return true
    }
    const currentTab = new URLSearchParams(currentLocation.search).get("tab")
    const nextTab = new URLSearchParams(nextLocation.search).get("tab")
    return currentTab !== nextTab
  })

  useEffect(() => {
    if (blocker.state === "blocked") {
      setDiscardOpen(true)
    }
  }, [blocker, blocker.state])

  useEffect(() => {
    if (!isDirty) {
      return undefined
    }
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener("beforeunload", warnBeforeUnload)
    return () => window.removeEventListener("beforeunload", warnBeforeUnload)
  }, [isDirty])

  const save = async () => {
    const error = validateName(name)
    setNameError(error)
    if (error) {
      return
    }

    setIsSaving(true)
    setFormError(null)

    try {
      await updateCurrentPerson({
        default_currency: currency,
        name: name.trim(),
      })
      toast.success("Profile updated.")
    } catch (saveError) {
      setFormError(errorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <SettingsSectionHeader
            description="Your name, default currency and email."
            icon={UserRound}
            title="Profile"
          />
        </CardHeader>
        <CardContent>
          <form
            className="flex max-w-md flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <Field data-invalid={Boolean(nameError)}>
              <FieldLabel htmlFor="profile-name">Name</FieldLabel>
              <Input
                aria-invalid={Boolean(nameError)}
                autoComplete="name"
                id="profile-name"
                maxLength={80}
                onChange={(event) => {
                  setName(event.target.value)
                  setNameError(null)
                }}
                value={name}
              />
              {nameError ? <FieldError>{nameError}</FieldError> : null}
            </Field>

            <Field>
              <FieldLabel htmlFor="profile-currency">
                Default currency
              </FieldLabel>
              <CurrencyCombobox
                disabled={isSaving}
                onChange={setCurrency}
                value={currency}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="profile-email">Email</FieldLabel>
              <Input
                className="bg-muted/40 text-muted-foreground"
                id="profile-email"
                readOnly
                value={me.email ?? "No email on this account"}
              />
            </Field>

            {formError && (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            <div className="flex items-center gap-3">
              <Button disabled={isSaving || !isDirty} type="submit">
                {isSaving ? "Saving..." : "Save changes"}
              </Button>
              {!isDirty && (
                <span className="text-muted-foreground text-sm">
                  Everything is saved.
                </span>
              )}
            </div>
          </form>
          <ReplayConsentSection meId={me.id} telemetry={telemetry} />
        </CardContent>
      </Card>
      <AlertDialog
        onOpenChange={(next) => {
          setDiscardOpen(next)
          if (!next && blocker.state === "blocked") {
            blocker.reset()
          }
        }}
        open={discardOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{DISCARD_PROFILE_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>
              {DISCARD_PROFILE_DESCRIPTION}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {DISCARD_PROFILE_KEEP_EDITING}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                setDiscardOpen(false)
                if (blocker.state === "blocked") {
                  blocker.proceed()
                }
              }}
            >
              {DISCARD_PROFILE_CONFIRM}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
