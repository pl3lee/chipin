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
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoRefreshError, setPhotoRefreshError] = useState<string | null>(
    null
  )
  const [isPhotoSaving, setIsPhotoSaving] = useState(false)
  const [isPhotoRefreshing, setIsPhotoRefreshing] = useState(false)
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

  const savePhoto = async (file: File) => {
    setPhotoError(null)
    setPhotoRefreshError(null)
    const error = validateAvatarFile(file.type, file.size)
    if (error) {
      setPhotoError(error)
      return
    }

    setIsPhotoSaving(true)
    try {
      const result = await uploadProfilePhoto(file, {
        queryClient,
        revalidate: () => revalidator.revalidate(),
      })
      if (result.refreshed) {
        setPhotoRefreshError(null)
        toast.success("Photo updated.")
      } else {
        setPhotoRefreshError(errorMessage(result.error))
      }
    } catch (saveError) {
      setPhotoError(errorMessage(saveError))
    } finally {
      setIsPhotoSaving(false)
    }
  }

  const removePhoto = async () => {
    setPhotoError(null)
    setPhotoRefreshError(null)
    setIsPhotoSaving(true)
    try {
      const result = await removeProfilePhoto({
        queryClient,
        revalidate: () => revalidator.revalidate(),
      })
      if (result.refreshed) {
        setPhotoRefreshError(null)
        toast.success("Photo removed.")
      } else {
        setPhotoRefreshError(errorMessage(result.error))
      }
    } catch (saveError) {
      setPhotoError(errorMessage(saveError))
    } finally {
      setIsPhotoSaving(false)
    }
  }

  const retryPhotoRefresh = async () => {
    setPhotoRefreshError(null)
    setIsPhotoRefreshing(true)
    try {
      const result = await refreshProfilePhoto({
        queryClient,
        revalidate: () => revalidator.revalidate(),
      })
      if (result.refreshed) {
        setPhotoRefreshError(null)
        toast.success("Profile refreshed.")
      } else {
        setPhotoRefreshError(errorMessage(result.error))
      }
    } finally {
      setIsPhotoRefreshing(false)
    }
  }

  const hasPhoto = me.avatar_url.length > 0

  return (
    <>
      <SettingsSection>
        <div className="mb-6 flex max-w-md flex-col gap-3 border-border border-b pb-6">
          <div className="flex items-center gap-4">
            <PersonAvatar
              avatarUrl={me.avatar_url}
              className="size-16 text-lg"
              id={me.id}
              name={me.name}
              size="lg"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  accept="image/jpeg,image/png"
                  aria-label="Profile photo file"
                  className="hidden"
                  onChange={(event) => {
                    const picked = event.target.files?.[0]
                    event.target.value = ""
                    if (picked) {
                      void savePhoto(picked)
                    }
                  }}
                  ref={photoInputRef}
                  type="file"
                />
                <Button
                  disabled={isPhotoSaving || isPhotoRefreshing}
                  onClick={() => photoInputRef.current?.click()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {hasPhoto ? "Replace photo" : "Choose photo"}
                </Button>
                {hasPhoto ? (
                  <Button
                    disabled={isPhotoSaving || isPhotoRefreshing}
                    onClick={() => void removePhoto()}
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
          {isPhotoSaving ? (
            <p className="text-muted-foreground text-sm" role="status">
              Updating photo...
            </p>
          ) : null}
          {isPhotoRefreshing ? (
            <p className="text-muted-foreground text-sm" role="status">
              Refreshing profile...
            </p>
          ) : null}
          {photoError ? (
            <p className="text-destructive text-sm" role="alert">
              {photoError}
            </p>
          ) : null}
          {photoRefreshError ? (
            <div className="flex flex-col items-start gap-2" role="alert">
              <p className="text-destructive text-sm">
                Your photo change went through, but we could not refresh your
                profile. {photoRefreshError}
              </p>
              <Button
                disabled={isPhotoSaving || isPhotoRefreshing}
                onClick={() => void retryPhotoRefresh()}
                size="sm"
                type="button"
                variant="outline"
              >
                Try again
              </Button>
            </div>
          ) : null}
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
