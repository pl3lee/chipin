import { Trash2 } from "lucide-react"
import { type ReactNode, useState } from "react"
import { Form, useNavigation } from "react-router"

import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader } from "~/components/ui/card"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { SettingsSectionHeader } from "~/features/settings/section-header"

export const DELETE_CONFIRM_WORD = "DELETE"

const staysLines: { content: ReactNode; id: string }[] = [
  {
    content:
      "Your name, email and photo are removed. Everything you shared stays: groups, expenses, payments and comments keep their history, and the people you shared them with keep the same balances.",
    id: "removed",
  },
  {
    content: (
      <>
        You stay in shared groups as{" "}
        <strong className="font-medium">Deleted user</strong>. Someone you owe
        can still record a payment to settle up.
      </>
    ),
    id: "shared-groups",
  },
  {
    content:
      "Groups nobody else ever shared are deleted with their expenses. Your connected agents and recurring expenses are removed, and you are signed out everywhere.",
    id: "deleted",
  },
  {
    content:
      "You cannot undo this. You can sign up again later with the same account, and you start fresh.",
    id: "undo",
  },
]

export function DeleteAccountSection() {
  const navigation = useNavigation()
  const [open, setOpen] = useState(false)
  const [confirmation, setConfirmation] = useState("")
  const isDeleting =
    navigation.state !== "idle" &&
    navigation.formAction === "/auth/delete-account"
  const canDelete = confirmation === DELETE_CONFIRM_WORD && !isDeleting

  const close = () => {
    if (isDeleting) {
      return
    }
    setOpen(false)
    setConfirmation("")
  }

  return (
    <Card className="mt-6 border-destructive/25">
      <CardHeader>
        <SettingsSectionHeader
          description="Delete your account and sign out everywhere."
          icon={Trash2}
          title="Delete account"
        />
      </CardHeader>
      <CardContent>
        <Button
          onClick={() => setOpen(true)}
          type="button"
          variant="destructive"
        >
          Delete account
        </Button>
      </CardContent>

      <Dialog
        onOpenChange={(next) => {
          if (next) {
            setOpen(true)
            return
          }
          close()
        }}
        open={open}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete account?</DialogTitle>
            <DialogDescription>
              This deletes your account for good.
            </DialogDescription>
          </DialogHeader>

          <Form
            action="/auth/delete-account"
            className="flex min-h-0 flex-1 flex-col"
            method="post"
            onSubmit={(event) => {
              if (!canDelete) {
                event.preventDefault()
              }
            }}
          >
            <DialogBody className="space-y-4 px-6 py-4">
              <ul className="flex list-disc flex-col gap-2 pl-5 text-muted-foreground text-sm leading-relaxed">
                {staysLines.map((line) => (
                  <li key={line.id}>{line.content}</li>
                ))}
              </ul>

              <Field>
                <FieldLabel htmlFor="delete-account-confirm">
                  Type {DELETE_CONFIRM_WORD} to confirm
                </FieldLabel>
                <Input
                  autoComplete="off"
                  disabled={isDeleting}
                  id="delete-account-confirm"
                  onChange={(event) => setConfirmation(event.target.value)}
                  value={confirmation}
                />
                <FieldDescription>
                  The word has to match exactly, in capitals.
                </FieldDescription>
              </Field>
            </DialogBody>

            <DialogFooter>
              <Button
                disabled={isDeleting}
                onClick={close}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button disabled={!canDelete} type="submit" variant="destructive">
                {isDeleting ? "Deleting..." : "Delete account"}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
