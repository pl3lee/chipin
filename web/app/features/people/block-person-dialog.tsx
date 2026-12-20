import { useQueryClient } from "@tanstack/react-query"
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
import {
  commentsFor,
  pruneCommentsByAuthor,
} from "~/features/expense-detail/comments-cache"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1BlocksPersonId,
  usePostV1Blocks,
} from "~/generated/api/client"

export function useUnblockPerson() {
  const client = useQueryClient()
  const writes = commentsFor(client)
  const unblock = useDeleteV1BlocksPersonId()
  return async (personId: string, name: string) => {
    if (writes.closed) {
      return
    }
    try {
      await unblock.mutateAsync({ personId })
      if (writes.closed) {
        return
      }
      await client.invalidateQueries()
      if (writes.closed) {
        return
      }
      toast.success(`Unblocked ${name}.`)
    } catch (error) {
      if (!writes.closed) {
        toast.error(errorMessage(error))
      }
    }
  }
}

export function BlockPersonDialog({
  open,
  onOpenChange,
  personId,
  name,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  personId: string
  name: string
}) {
  const client = useQueryClient()
  const writes = commentsFor(client)
  const block = usePostV1Blocks()
  const unblockPerson = useUnblockPerson()
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const submit = async () => {
    setPending(true)
    setError("")
    try {
      await block.mutateAsync({ data: { person_id: personId } })
      if (writes.closed) {
        return
      }
      pruneCommentsByAuthor(client, personId)
      void client.invalidateQueries().catch(() => undefined)
      onOpenChange(false)
      toast.success(`Blocked ${name}.`, {
        action: {
          label: "Undo",
          onClick: () => void unblockPerson(personId, name),
        },
      })
    } catch (cause) {
      if (!writes.closed) {
        setError(errorMessage(cause))
      }
    } finally {
      setPending(false)
    }
  }
  return (
    <AlertDialog onOpenChange={onOpenChange} open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Block {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            You won&apos;t see their comments, and neither of you can add the
            other to a new group or a new direct expense. Shared groups and
            balances stay, so you can still settle up. {name} won&apos;t be
            told.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p className="px-6 text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={pending}
            onClick={() => void submit()}
          >
            Block
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
