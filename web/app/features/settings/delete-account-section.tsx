import { useState } from "react"
import { Form, useNavigation } from "react-router"

import { Button } from "~/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"

export const DELETE_CONFIRM_WORD = "DELETE"

const staysLines = [
  "Your name, email and photo are removed. Everything you shared stays: groups, expenses, payments and comments keep their history, and the people you shared them with keep the same balances.",
  "You stay in shared groups as Deleted user, and anyone who owes you or is owed money can still settle up.",
  "Groups where nobody else has joined are deleted with their expenses. Your API keys, agent connections and recurring expenses are removed, and you are signed out everywhere.",
  "You cannot undo this. You can sign up again later with the same Google account and start fresh.",
] as const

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
    <Card className="mt-6 max-w-2xl border-destructive/25">
      <CardHeader>
        <CardTitle>Delete account</CardTitle>
        <CardDescription>
          Delete your account and sign out everywhere. Shared expenses and
          balances stay correct for the people you shared them with.
        </CardDescription>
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
            className="flex flex-col gap-4 px-6 pb-4"
            method="post"
            onSubmit={(event) => {
              if (!canDelete) {
                event.preventDefault()
              }
            }}
          >
            <ul className="flex list-disc flex-col gap-2 pl-5 text-muted-foreground text-sm leading-relaxed">
              {staysLines.map((line) => (
                <li key={line}>{line}</li>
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

            <DialogFooter className="-mx-6 mt-1 -mb-4">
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
