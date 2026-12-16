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
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1BlocksPersonId,
  usePostV1Blocks,
} from "~/generated/api/client"

export function useUnblockPerson() {
  const client = useQueryClient()
  const unblock = useDeleteV1BlocksPersonId()
  return async (personId: string, name: string) => {
    try {
      await unblock.mutateAsync({ personId })
      await client.invalidateQueries()
      toast.success(`Unblocked ${name}.`)
    } catch (error) {
      toast.error(errorMessage(error))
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
  const block = usePostV1Blocks()
  const unblockPerson = useUnblockPerson()
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const submit = async () => {
    setPending(true)
    setError("")
    try {
      await block.mutateAsync({ data: { person_id: personId } })
      await client.invalidateQueries()
      onOpenChange(false)
      toast.success(`Blocked ${name}.`, {
        action: {
          label: "Undo",
          onClick: () => void unblockPerson(personId, name),
        },
      })
    } catch (cause) {
      setError(errorMessage(cause))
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
