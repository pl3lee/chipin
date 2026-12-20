import {
  addFriendBody,
  type FriendFormErrors,
  type FriendInput,
  friendAddedMessage,
  friendDiscardCopy,
  friendFormIsDirty,
  validateFriendInput,
} from "@chipin/core/friend-form"
import { useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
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
  DialogBody,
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
  const [seenOpen, setSeenOpen] = useState(open)
  const formGeneration = useRef(open ? 1 : 0)
  const createFriend = usePostV1Friends()
  const saving = createFriend.isPending
  if (seenOpen !== open) {
    setSeenOpen(open)
    if (open) {
      formGeneration.current += 1
    }
  }

  const finishClose = () => {
    setDiscardOpen(false)
    onOpenChange(false)
    setInput(emptyInput)
    setErrors({})
    setFormError(null)
  }

  const requestClose = () => {
    if (saving) {
      return
    }
    if (friendFormIsDirty(input)) {
      setDiscardOpen(true)
      return
    }
    finishClose()
  }

  const submit = async () => {
    if (saving) {
      return
    }
    const nextErrors = validateFriendInput(input)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    setFormError(null)
    const generation = formGeneration.current
    try {
      const created = await createFriend.mutateAsync({
        data: addFriendBody(input),
      })
      const person = successData(created.data)
      await queryClient.invalidateQueries()
      if (formGeneration.current !== generation) {
        return
      }
      toast.success(friendAddedMessage(person?.name ?? input.name.trim()))
      finishClose()
    } catch (error) {
      if (formGeneration.current === generation) {
        setFormError(errorMessage(error))
      }
    }
  }

  return (
    <>
      <Dialog
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            onOpenChange(true)
          } else {
            requestClose()
          }
        }}
        open={open}
      >
        <DialogContent>
          <DialogHeader className="shrink-0">
            <DialogTitle>Add a friend</DialogTitle>
            <DialogDescription>
              Add someone you split costs with.
            </DialogDescription>
          </DialogHeader>

          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <DialogBody className="px-6 pb-4">
              <div className="flex flex-col gap-4">
                <Field data-invalid={Boolean(errors.name)}>
                  <FieldLabel htmlFor="add-friend-name">Name</FieldLabel>
                  <Input
                    aria-invalid={Boolean(errors.name)}
                    autoFocus
                    disabled={saving}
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
                  {errors.name ? <FieldError>{errors.name}</FieldError> : null}
                </Field>

                <Field data-invalid={Boolean(errors.email)}>
                  <FieldLabel htmlFor="add-friend-email">
                    Email (optional)
                  </FieldLabel>
                  <Input
                    aria-invalid={Boolean(errors.email)}
                    autoComplete="email"
                    disabled={saving}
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
                      With an email, they can sign in and claim their history.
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
              </div>
            </DialogBody>
            <DialogFooter className="flex-row items-center justify-end">
              <Button
                disabled={saving}
                onClick={requestClose}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button disabled={createFriend.isPending} type="submit">
                {createFriend.isPending ? "Adding..." : "Add a friend"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog onOpenChange={setDiscardOpen} open={discardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{friendDiscardCopy.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {friendDiscardCopy.body}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{friendDiscardCopy.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={finishClose} variant="destructive">
              {friendDiscardCopy.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
