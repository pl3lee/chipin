import {
  type FriendFormErrors,
  type FriendInput,
  validateFriendInput,
} from "@chipin/core/friend-form"
import type { Person } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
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
  FieldLabel,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { errorMessage } from "~/features/shell/error-message"
import { usePatchV1PeopleByPersonId } from "~/generated/api/client"

export type EditPersonDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  person: Person
}

export function EditPersonDialog({
  onOpenChange,
  open,
  person,
}: EditPersonDialogProps) {
  const queryClient = useQueryClient()
  const [input, setInput] = useState<FriendInput>({
    email: person.email ?? "",
    name: person.name,
  })
  const [errors, setErrors] = useState<FriendFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const updatePerson = usePatchV1PeopleByPersonId()
  const [seenPerson, setSeenPerson] = useState({
    email: person.email,
    name: person.name,
    open,
  })
  if (
    seenPerson.open !== open ||
    seenPerson.email !== person.email ||
    seenPerson.name !== person.name
  ) {
    setSeenPerson({ email: person.email, name: person.name, open })
    if (open) {
      setInput({ email: person.email ?? "", name: person.name })
      setErrors({})
      setFormError(null)
    }
  }

  const submit = async () => {
    const nextErrors = validateFriendInput(input)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    setFormError(null)
    try {
      await updatePerson.mutateAsync({
        data: {
          email: input.email.trim(),
          name: input.name.trim(),
        },
        personId: person.id,
      })
      await queryClient.invalidateQueries()
      toast.success("Details updated.")
      onOpenChange(false)
    } catch (error) {
      setFormError(errorMessage(error))
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit details</DialogTitle>
          <DialogDescription>
            {person.name} is a placeholder: they have not signed in yet.
            Correcting the name or email here keeps every expense and balance
            they are part of.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4 px-6 pb-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="edit-person-name">Name</FieldLabel>
            <Input
              aria-invalid={Boolean(errors.name)}
              id="edit-person-name"
              maxLength={80}
              onChange={(event) => {
                setInput((current) => ({
                  ...current,
                  name: event.target.value,
                }))
                setErrors((current) => ({ ...current, name: undefined }))
              }}
              value={input.name}
            />
            {errors.name ? <FieldError>{errors.name}</FieldError> : null}
          </Field>

          <Field data-invalid={Boolean(errors.email)}>
            <FieldLabel htmlFor="edit-person-email">Email</FieldLabel>
            <Input
              aria-invalid={Boolean(errors.email)}
              autoComplete="email"
              id="edit-person-email"
              onChange={(event) => {
                setInput((current) => ({
                  ...current,
                  email: event.target.value,
                }))
                setErrors((current) => ({ ...current, email: undefined }))
              }}
              type="email"
              value={input.email}
            />
            {errors.email ? (
              <FieldError>{errors.email}</FieldError>
            ) : (
              <FieldDescription>
                With the right email they can sign in and take over this
                placeholder.
              </FieldDescription>
            )}
          </Field>

          {formError && (
            <p
              className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm"
              role="alert"
            >
              {formError}
            </p>
          )}

          <DialogFooter className="-mx-6 mt-1 -mb-4">
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <Button disabled={updatePerson.isPending} type="submit">
              {updatePerson.isPending ? "Saving..." : "Save details"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
