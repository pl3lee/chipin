import {
  DISCARD_GROUP_CONFIRM,
  DISCARD_GROUP_DESCRIPTION,
  DISCARD_GROUP_KEEP_EDITING,
  DISCARD_GROUP_TITLE,
} from "@chipin/core/discard-group"
import type { CreateGroupRequestBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useBlocker, useNavigate } from "react-router"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { errorMessage } from "~/features/shell/error-message"
import { useGetV1Me, usePostV1Groups } from "~/generated/api/client"
import { DEFAULT_GROUP_KIND, GROUP_KINDS, type GroupKind } from "./group-kind"
import { PersonSearch } from "./person-search"

type NewPerson = {
  email: string
  key: string
  name: string
}

export type CreateGroupDialogProps = {
  defaultCurrency?: string
  onOpenChange?: (open: boolean) => void
  open?: boolean
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const validateName = (value: string) => {
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return "Give the group a name."
  }
  if (trimmed.length > 80) {
    return "Keep the name under 80 characters."
  }
  return null
}

export function CreateGroupDialog({
  defaultCurrency,
  onOpenChange,
  open,
}: CreateGroupDialogProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const meQuery = useGetV1Me({
    query: { enabled: defaultCurrency === undefined && Boolean(open) },
  })
  const me = meQuery.data?.status === 200 ? meQuery.data.data : undefined
  const currency = defaultCurrency ?? me?.default_currency ?? "USD"

  const [name, setName] = useState("")
  const [kind, setKind] = useState<GroupKind>(DEFAULT_GROUP_KIND)
  const [selectedCurrency, setSelectedCurrency] = useState(currency)
  const [members, setMembers] = useState<
    { id: string; isPlaceholder: boolean; name: string; personId: string }[]
  >([])
  const [newPeople, setNewPeople] = useState<NewPerson[]>([])
  const [nameError, setNameError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [locked, setLocked] = useState(false)
  const closingRef = useRef(false)
  const createdRef = useRef(false)

  const createGroup = usePostV1Groups()

  const reset = () => {
    setName("")
    setKind(DEFAULT_GROUP_KIND)
    setSelectedCurrency(currency)
    setMembers([])
    setNewPeople([])
    setNameError(null)
    setFormError(null)
    setResetKey((value) => value + 1)
  }

  const dirty =
    name.trim().length > 0 ||
    kind !== DEFAULT_GROUP_KIND ||
    selectedCurrency !== currency ||
    members.length > 0 ||
    newPeople.length > 0

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      Boolean(open) &&
      (dirty || locked) &&
      !createdRef.current &&
      !closingRef.current &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search)
  )

  useEffect(() => {
    if (open) {
      createdRef.current = false
      closingRef.current = false
      setLocked(false)
    }
  }, [open])

  useEffect(() => {
    if (blocker.state === "blocked") {
      if (locked) {
        blocker.reset()
        return
      }
      setDiscardOpen(true)
    }
  }, [blocker, blocker.state, locked])

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      if (locked) {
        return
      }
      if (dirty && !closingRef.current) {
        setDiscardOpen(true)
        return
      }
      reset()
    }
    onOpenChange?.(next)
  }

  const invalidEmail = newPeople.find(
    (person) =>
      person.email.trim().length > 0 && !EMAIL_PATTERN.test(person.email.trim())
  )

  const submit = async () => {
    if (locked) {
      return
    }
    const error = validateName(name)
    setNameError(error)
    setFormError(null)
    if (error) {
      return
    }
    if (invalidEmail) {
      setFormError(
        `"${invalidEmail.email}" is not a valid email address for ${invalidEmail.name}.`
      )
      return
    }

    const memberInputs: NonNullable<CreateGroupRequestBody["members"]> = [
      ...members.map((member) => ({ person_id: member.personId })),
      ...newPeople.map((person) => ({
        name: person.name,
        ...(person.email.trim() ? { email: person.email.trim() } : {}),
      })),
    ]

    setLocked(true)
    try {
      const response = await createGroup.mutateAsync({
        data: {
          default_currency: selectedCurrency,
          kind,
          members: memberInputs,
          name: name.trim(),
        },
      })
      if (response.status !== 200) {
        throw new Error("The group could not be created.")
      }

      createdRef.current = true
      closingRef.current = true
      toast.success(`${response.data.name} created.`)
      reset()
      onOpenChange?.(false)
      void queryClient.invalidateQueries()
      navigate(`/app/groups/${response.data.id}?invite=1`)
    } catch (submitError) {
      setLocked(false)
      setFormError(errorMessage(submitError))
    }
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open={open ?? false}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>
            A group holds the expenses you share with the same people, like a
            home or a trip.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
          <FieldGroup>
            <Field data-invalid={Boolean(nameError)}>
              <FieldLabel htmlFor="create-group-name">Name</FieldLabel>
              <Input
                aria-invalid={Boolean(nameError)}
                autoFocus
                disabled={locked}
                id="create-group-name"
                maxLength={80}
                onChange={(event) => {
                  setName(event.target.value)
                  setNameError(null)
                }}
                placeholder="Maple Street"
                value={name}
              />
              {nameError ? <FieldError>{nameError}</FieldError> : null}
            </Field>

            <Field>
              <FieldLabel>Kind</FieldLabel>
              <ToggleGroup
                className="grid w-full grid-cols-2 gap-1 sm:grid-cols-4"
                disabled={locked}
                onValueChange={(value) => {
                  const next = value[0]
                  if (next && GROUP_KINDS.some((entry) => entry.id === next)) {
                    setKind(next as GroupKind)
                  }
                }}
                value={[kind]}
              >
                {GROUP_KINDS.map((entry) => (
                  <ToggleGroupItem
                    className="h-auto flex-col gap-1.5 px-2 py-2.5 text-xs"
                    key={entry.id}
                    value={entry.id}
                  >
                    <entry.icon />
                    {entry.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FieldDescription>
                {GROUP_KINDS.find((entry) => entry.id === kind)?.hint}
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="create-group-members">People</FieldLabel>
              {members.length > 0 || newPeople.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {members.map((member) => (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary py-1 pr-1 pl-1.5 text-xs"
                      key={member.id}
                    >
                      <PersonAvatar
                        id={member.personId}
                        isPlaceholder={member.isPlaceholder}
                        name={member.name}
                        size="sm"
                      />
                      <span className="max-w-40 truncate font-medium">
                        {member.name}
                      </span>
                      <button
                        aria-label={`Remove ${member.name}`}
                        disabled={locked}
                        className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        onClick={() => {
                          setMembers((current) =>
                            current.filter((entry) => entry.id !== member.id)
                          )
                        }}
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {newPeople.map((person) => (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border border-foreground/35 border-dashed bg-card py-1 pr-1 pl-2 text-xs"
                      key={person.key}
                    >
                      <span className="max-w-40 truncate font-medium">
                        {person.name}
                      </span>
                      <span className="text-muted-foreground">new</span>
                      <button
                        aria-label={`Remove ${person.name}`}
                        disabled={locked}
                        className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        onClick={() => {
                          setNewPeople((current) =>
                            current.filter((entry) => entry.key !== person.key)
                          )
                        }}
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              <PersonSearch
                disabled={locked}
                excludeIds={members.map((member) => member.personId)}
                inputId="create-group-members"
                key={resetKey}
                onCreate={(newName) => {
                  setNewPeople((current) => [
                    ...current,
                    {
                      email: "",
                      key: `new-${Date.now()}-${current.length}`,
                      name: newName,
                    },
                  ])
                }}
                onSelect={(person) => {
                  setMembers((current) =>
                    current.some((member) => member.personId === person.id)
                      ? current
                      : [
                          ...current,
                          {
                            id: person.id,
                            isPlaceholder: person.is_placeholder,
                            name: person.name,
                            personId: person.id,
                          },
                        ]
                  )
                }}
                placeholder="Search people, or add someone by name"
              />
              <FieldDescription>
                You are always a member. New people become placeholders you can
                invite later.
              </FieldDescription>
            </Field>

            {newPeople.length > 0 ? (
              <Field>
                <FieldLabel>New people</FieldLabel>
                <div className="grid gap-2">
                  {newPeople.map((person, index) => (
                    <div
                      className="flex items-center gap-2 rounded-lg border border-border border-dashed p-2"
                      key={person.key}
                    >
                      <PersonAvatar
                        id={person.key}
                        isPlaceholder
                        name={person.name}
                        size="sm"
                      />
                      <span className="w-28 shrink-0 truncate font-medium text-sm">
                        {person.name}
                      </span>
                      <Input
                        aria-label={`Email for ${person.name}`}
                        className="h-8"
                        disabled={locked}
                        onChange={(event) => {
                          const value = event.target.value
                          setNewPeople((current) =>
                            current.map((entry, entryIndex) =>
                              entryIndex === index
                                ? { ...entry, email: value }
                                : entry
                            )
                          )
                        }}
                        placeholder="Email (optional)"
                        type="email"
                        value={person.email}
                      />
                    </div>
                  ))}
                </div>
                <FieldDescription>
                  A matching Google sign-in claims the placeholder, with every
                  expense kept.
                </FieldDescription>
              </Field>
            ) : null}

            <Field>
              <FieldLabel>Currency</FieldLabel>
              <CurrencyCombobox
                disabled={locked}
                onChange={setSelectedCurrency}
                value={selectedCurrency}
              />
              <FieldDescription>
                New expenses start in this currency. It can be changed later.
              </FieldDescription>
            </Field>
          </FieldGroup>

          {formError ? (
            <Alert className="mt-4" variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            disabled={locked}
            onClick={() => handleOpenChange(false)}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            disabled={locked}
            onClick={() => {
              void submit()
            }}
            type="button"
          >
            {createGroup.isPending ? "Creating..." : "Create group"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <AlertDialog
        onOpenChange={(next) => {
          setDiscardOpen(next)
          if (!next && !closingRef.current && blocker.state === "blocked") {
            blocker.reset()
          }
        }}
        open={discardOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{DISCARD_GROUP_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>
              {DISCARD_GROUP_DESCRIPTION}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (blocker.state === "blocked") {
                  blocker.reset()
                }
              }}
            >
              {DISCARD_GROUP_KEEP_EDITING}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                closingRef.current = true
                setDiscardOpen(false)
                if (blocker.state === "blocked") {
                  blocker.proceed()
                  return
                }
                handleOpenChange(false)
              }}
            >
              {DISCARD_GROUP_CONFIRM}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
