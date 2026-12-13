import type { Telemetry } from "@chipin/core/telemetry"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { ReplayConsentSection } from "~/features/settings/replay-consent-section"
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

  useEffect(() => {
    setName(me.name)
    setCurrency(me.default_currency)
  }, [me.default_currency, me.name])

  const isDirty = name.trim() !== me.name || currency !== me.default_currency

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
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Profile</CardTitle>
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
            {nameError ? (
              <FieldError>{nameError}</FieldError>
            ) : (
              <FieldDescription>
                This is the name on expenses and balances.
              </FieldDescription>
            )}
          </Field>

          <Field>
            <FieldLabel htmlFor="profile-currency">Default currency</FieldLabel>
            <CurrencyCombobox
              disabled={isSaving}
              onChange={setCurrency}
              value={currency}
            />
            <FieldDescription>
              New groups and expenses start in this currency.
            </FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="profile-email">Email</FieldLabel>
            <Input
              className="bg-muted/40 text-muted-foreground"
              id="profile-email"
              readOnly
              value={me.email ?? "No email on this account"}
            />
            <FieldDescription>
              Verified when you signed in. It cannot be changed here.
            </FieldDescription>
          </Field>

          {formError && (
            <p
              className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm"
              role="alert"
            >
              {formError}
            </p>
          )}

          <div className="flex items-center gap-3">
            <Button disabled={isSaving || !isDirty} type="submit">
              {isSaving ? "Saving..." : "Save changes"}
            </Button>
            {!isDirty && (
              <span className="text-muted-foreground text-xs">
                Everything is saved.
              </span>
            )}
          </div>
        </form>
        <ReplayConsentSection meId={me.id} telemetry={telemetry} />
      </CardContent>
    </Card>
  )
}
