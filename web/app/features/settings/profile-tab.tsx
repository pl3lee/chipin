import { validateAvatarFile } from "@chipin/core/avatar"
import {
  DISCARD_PROFILE_CONFIRM,
  DISCARD_PROFILE_DESCRIPTION,
  DISCARD_PROFILE_KEEP_EDITING,
  DISCARD_PROFILE_TITLE,
} from "@chipin/core/profile-discard"
import type { Telemetry } from "@chipin/core/telemetry"
import { useQueryClient } from "@tanstack/react-query"
import { TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useBlocker, useRevalidator } from "react-router"
import { toast } from "sonner"
import { PersonAvatar } from "~/components/person-avatar"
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
import { Field, FieldError, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import {
  refreshProfilePhoto,
  removeProfilePhoto,
  uploadProfilePhoto,
} from "~/features/settings/profile-photo"
import { ReplayConsentSection } from "~/features/settings/replay-consent-section"
import { SettingsSection } from "~/features/settings/settings-section"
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
  const queryClient = useQueryClient()
  const revalidator = useRevalidator()
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [photoStatus, setPhotoStatus] = useState<
    | { kind: "saving" }
    | { kind: "refresh-error" }
    | { kind: "error" | "saved"; message: string }
    | null
  >(null)
  const [isPhotoRefreshing, setIsPhotoRefreshing] = useState(false)
  const isPhotoSaving = photoStatus?.kind === "saving"
  const photoRefreshError = photoStatus?.kind === "refresh-error"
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

  const changePhoto = async (file?: File) => {
    if (file) {
      const error = validateAvatarFile(file.type, file.size)
      if (error) {
        setPhotoStatus({ kind: "error", message: error })
        return
      }
    }

    setPhotoStatus({ kind: "saving" })
    const dependencies = {
      queryClient,
      revalidate: () => revalidator.revalidate(),
    }
    try {
      const result = file
        ? await uploadProfilePhoto(file, dependencies)
        : await removeProfilePhoto(dependencies)
      setPhotoStatus(
        result.refreshed
          ? {
              kind: "saved",
              message: file ? "Photo updated." : "Photo removed.",
            }
          : { kind: "refresh-error" }
      )
    } catch (error) {
      setPhotoStatus({ kind: "error", message: errorMessage(error) })
    }
  }

  const retryPhotoRefresh = async () => {
    setIsPhotoRefreshing(true)
    try {
      const result = await refreshProfilePhoto({
        queryClient,
        revalidate: () => revalidator.revalidate(),
      })
      setPhotoStatus(
        result.refreshed
          ? { kind: "saved", message: "Profile refreshed." }
          : { kind: "refresh-error" }
      )
    } finally {
      setIsPhotoRefreshing(false)
    }
  }

  const hasPhoto = me.avatar_url.length > 0

  return (
    <>
      <SettingsSection>
        <div className="mb-6 flex max-w-md flex-col gap-3 border-border border-b pb-6">
          <div className="flex items-center gap-4 max-sm:flex-wrap">
            <PersonAvatar
              avatarUrl={me.avatar_url}
              className="size-16 text-lg"
              id={me.id}
              name={me.name}
              size="lg"
            />
            <div className="flex min-w-0 flex-1 basis-40 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  accept="image/jpeg,image/png"
                  aria-label="Profile photo file"
                  className="hidden"
                  onChange={(event) => {
                    const picked = event.target.files?.[0]
                    event.target.value = ""
                    if (picked) {
                      void changePhoto(picked)
                    }
                  }}
                  ref={photoInputRef}
                  type="file"
                />
                <Button
                  className="h-auto min-h-11 max-w-full whitespace-normal max-lg:scroll-mt-16 max-lg:scroll-mb-24"
                  disabled={isPhotoSaving || photoRefreshError}
                  onClick={() => photoInputRef.current?.click()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {hasPhoto ? "Replace photo" : "Choose photo"}
                </Button>
                {hasPhoto ? (
                  <Button
                    className="h-auto min-h-11 max-w-full whitespace-normal max-lg:scroll-mt-16 max-lg:scroll-mb-24"
                    disabled={isPhotoSaving || photoRefreshError}
                    onClick={() => void changePhoto()}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Remove photo
                  </Button>
                ) : null}
              </div>
              <p className="text-muted-foreground text-xs">
                JPEG or PNG up to 5 MB.
              </p>
            </div>
          </div>
          <div className="min-h-[1lh] text-sm">
            <p
              aria-atomic="true"
              className={
                photoRefreshError || photoStatus?.kind === "error"
                  ? "text-destructive"
                  : "text-muted-foreground"
              }
              role="status"
            >
              {photoStatus?.kind === "saving"
                ? "Updating photo..."
                : photoStatus?.kind === "refresh-error"
                  ? "Your photo change was saved, but we couldn’t refresh your profile."
                  : photoStatus?.message}
            </p>
            {photoRefreshError ? (
              <Button
                className="mt-2 h-auto min-h-11 max-w-full whitespace-normal max-lg:scroll-mt-16 max-lg:scroll-mb-24"
                disabled={isPhotoRefreshing}
                onClick={() => void retryPhotoRefresh()}
                size="sm"
                type="button"
                variant="outline"
              >
                {isPhotoRefreshing ? "Refreshing profile…" : "Refresh profile"}
              </Button>
            ) : null}
          </div>
        </div>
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
            <FieldLabel htmlFor="profile-currency">Default currency</FieldLabel>
            <CurrencyCombobox
              disabled={isSaving}
              id="profile-currency"
              onChange={setCurrency}
              searchInPopup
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

          <div className="flex flex-wrap items-center gap-3">
            <Button
              className="h-auto min-h-11 max-w-full whitespace-normal"
              disabled={isSaving || !isDirty}
              type="submit"
            >
              {isSaving ? "Saving..." : "Save changes"}
            </Button>
            {!isDirty && (
              <span className="text-muted-foreground text-sm">
                Everything is saved.
              </span>
            )}
          </div>
        </form>
      </SettingsSection>
      <ReplayConsentSection meId={me.id} telemetry={telemetry} />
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
