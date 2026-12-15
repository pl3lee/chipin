import {
  addFriendBody,
  type FriendFormErrors,
  type FriendInput,
  friendAddedMessage,
  validateFriendInput,
} from "@chipin/core/friend-form"
import { useQueryClient } from "@tanstack/react-query"
import { UserPlus } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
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
  FieldLabel,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { errorMessage } from "~/features/shell/error-message"
import { usePostV1Friends } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export type AddFriendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const emptyInput: FriendInput = { email: "", name: "" }

export function AddFriendDialog({ open, onOpenChange }: AddFriendDialogProps) {
  const queryClient = useQueryClient()
  const [input, setInput] = useState<FriendInput>(emptyInput)
  const [errors, setErrors] = useState<FriendFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  const createFriend = usePostV1Friends()

  const finishClose = () => {
    setDiscardOpen(false)
    onOpenChange(false)
    setInput(emptyInput)
    setErrors({})
    setFormError(null)
  }

  const close = (discard = false) => {
    const hasUnsavedFriend =
      input.name.trim() !== "" || input.email.trim() !== ""
    if (!discard && hasUnsavedFriend) {
      setDiscardOpen(true)
      return
    }
    finishClose()
  }

  const submit = async () => {
    const nextErrors = validateFriendInput(input)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    setFormError(null)
    try {
      const created = await createFriend.mutateAsync({
        data: addFriendBody(input),
      })
      const person = successData(created.data)
      await queryClient.invalidateQueries()
      toast.success(friendAddedMessage(person?.name ?? input.name.trim()))
      close(true)
    } catch (error) {
      setFormError(errorMessage(error))
    }
  }

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          onOpenChange(true)
        } else {
          close()
        }
      }}
      open={open}
    >
      <DialogContent>
        <DialogHeader>
          <span className="mb-2 inline-flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <UserPlus className="size-5" />
          </span>
          <DialogTitle>Add a friend</DialogTitle>
          <DialogDescription>
            Add someone you share costs with. People without a ChipIn account
            become placeholders now and claim their history when they sign up
            with that email.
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
            <FieldLabel htmlFor="add-friend-name">Name</FieldLabel>
            <Input
              aria-invalid={Boolean(errors.name)}
              autoFocus
              id="add-friend-name"
              maxLength={80}
              onChange={(event) => {
                setInput((current) => ({
                  ...current,
                  name: event.target.value,
                }))
                setErrors((current) => ({ ...current, name: undefined }))
              }}
              placeholder="Sam Rivera"
              value={input.name}
            />
            {errors.name ? (
              <FieldError>{errors.name}</FieldError>
            ) : (
              <FieldDescription>
                This is the name on their expenses and balances.
              </FieldDescription>
            )}
          </Field>

          <Field data-invalid={Boolean(errors.email)}>
            <FieldLabel htmlFor="add-friend-email">Email (optional)</FieldLabel>
            <Input
              aria-invalid={Boolean(errors.email)}
              autoComplete="email"
              id="add-friend-email"
              onChange={(event) => {
                setInput((current) => ({
                  ...current,
                  email: event.target.value,
                }))
                setErrors((current) => ({ ...current, email: undefined }))
              }}
              placeholder="sam@example.com"
              type="email"
              value={input.email}
            />
            {errors.email ? (
              <FieldError>{errors.email}</FieldError>
            ) : (
              <FieldDescription>
                With an email, an existing ChipIn member is added straight to
                your friends.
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
            <Button onClick={() => close()} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={createFriend.isPending} type="submit">
              {createFriend.isPending ? "Adding..." : "Add friend"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <AlertDialog onOpenChange={setDiscardOpen} open={discardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this friend?</AlertDialogTitle>
            <AlertDialogDescription>
              Your changes will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => close(true)}
              variant="destructive"
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
