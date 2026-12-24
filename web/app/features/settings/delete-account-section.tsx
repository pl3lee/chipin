import { useState } from "react"
import { Form, useNavigation } from "react-router"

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
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { SettingsSection } from "~/features/settings/settings-section"

export const DELETE_CONFIRM_WORD = "DELETE"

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
    <SettingsSection
      description="Delete your account and sign out everywhere."
      title="Delete account"
    >
      <div>
        <Button
          onClick={() => setOpen(true)}
          type="button"
          variant="destructive"
        >
          Delete account
        </Button>
      </div>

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
        <DialogContent className="wrap-anywhere">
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
              <section className="space-y-2 text-sm">
                <h3 className="font-medium">Removed</h3>
                <ul className="list-disc space-y-2 pl-5 text-muted-foreground leading-relaxed">
                  <li>Your name, email and photo are removed.</li>
                  <li>
                    Groups nobody else ever shared are deleted with their
                    expenses.
                  </li>
                  <li>
                    Your connected agents and recurring expenses are removed,
                    and you are signed out everywhere.
                  </li>
                </ul>
              </section>
              <section className="space-y-2 text-sm">
                <h3 className="font-medium">Kept for others</h3>
                <ul className="list-disc space-y-2 pl-5 text-muted-foreground leading-relaxed">
                  <li>
                    Shared groups, expenses, payments and comments keep their
                    history, and the people you shared them with keep the same
                    balances.
                  </li>
                  <li>
                    You stay in shared groups as{" "}
                    <strong className="font-medium">Deleted user</strong>.
                    Someone you owe can still record a payment to settle up.
                  </li>
                </ul>
              </section>

              <Field>
                <p
                  className="font-medium text-destructive"
                  id="delete-account-warning"
                >
                  You cannot undo this.
                </p>
                <FieldLabel htmlFor="delete-account-confirm">
                  Type {DELETE_CONFIRM_WORD} to confirm
                </FieldLabel>
                <Input
                  aria-describedby="delete-account-warning delete-account-instructions"
                  autoComplete="off"
                  disabled={isDeleting}
                  id="delete-account-confirm"
                  onChange={(event) => setConfirmation(event.target.value)}
                  value={confirmation}
                />
                <FieldDescription id="delete-account-instructions">
                  The word has to match exactly, in capitals. You can sign up
                  again later with the same account, and you start fresh.
                </FieldDescription>
              </Field>
            </DialogBody>

            <DialogFooter>
              <Button
                className="h-auto min-h-11 whitespace-normal"
                disabled={isDeleting}
                onClick={close}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button
                className="h-auto min-h-11 whitespace-normal"
                disabled={!canDelete}
                type="submit"
                variant="destructive"
              >
                {isDeleting ? "Deleting..." : "Delete account"}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
