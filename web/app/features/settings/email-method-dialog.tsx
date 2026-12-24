import { emailSignInMessage } from "@chipin/core/email-sign-in"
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
import { Field, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { useEmailCodeCountdown } from "~/features/auth/email-code-input"
import { EmailCodeStep } from "~/features/auth/email-code-step"
import {
  usePostV1MeSignInMethodsEmailStart,
  usePostV1MeSignInMethodsEmailVerify,
} from "~/generated/api/client"
import { ApiError } from "~/lib/orval-fetch"
import { CONNECTED_MESSAGE } from "./sign-in-methods"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConnected: () => void
}

const failureKey = (error: unknown) =>
  error instanceof ApiError &&
  typeof error.data === "object" &&
  error.data !== null &&
  "key" in error.data
    ? String(error.data.key)
    : null

const failureMessage = (error: unknown) => emailSignInMessage(failureKey(error))

export function EmailMethodDialog({ open, onOpenChange, onConnected }: Props) {
  const start = usePostV1MeSignInMethodsEmailStart()
  const verify = usePostV1MeSignInMethodsEmailVerify()
  const [step, setStep] = useState<"email" | "code">("email")
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [resent, setResent] = useState(false)
  const { secondsLeft, startCountdown } = useEmailCodeCountdown()
  const busy = start.isPending || verify.isPending
  const [seenOpen, setSeenOpen] = useState(open)
  if (seenOpen !== open) {
    setSeenOpen(open)
    if (open) {
      setStep("email")
      setEmail("")
      setCode("")
      setError(null)
      setResent(false)
    }
  }

  const sendCode = async (isResend = false) => {
    setError(null)
    try {
      await start.mutateAsync({ data: { email } })
      setStep("code")
      setCode("")
      setResent(isResend)
      startCountdown()
    } catch (failure) {
      const key = failureKey(failure)
      if (key === "already_connected") {
        onConnected()
        onOpenChange(false)
        return
      }
      setError(emailSignInMessage(key))
    }
  }

  const connect = async (value: string) => {
    if (busy || value.length !== 6) return
    setError(null)
    try {
      await verify.mutateAsync({ data: { email, code: value } })
      onOpenChange(false)
      onConnected()
      toast.success(CONNECTED_MESSAGE)
    } catch (failure) {
      const key = failureKey(failure)
      if (key === "already_connected") {
        onConnected()
        onOpenChange(false)
        return
      }
      setError(failureMessage(failure))
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="overflow-y-auto max-sm:w-[calc(100%-24px)] max-sm:[&>[data-slot=dialog-close]]:top-[8px] max-sm:[&>[data-slot=dialog-close]]:right-[8px] max-sm:[&>[data-slot=dialog-close]]:size-[44px] max-sm:[&>[data-slot=dialog-close]]:min-h-0 max-sm:[&>[data-slot=dialog-close]]:min-w-0">
        <DialogHeader className="max-sm:p-[12px] max-sm:pr-[12px]">
          <DialogTitle className="max-sm:min-h-[44px] max-sm:pr-[52px]">
            Connect Email
          </DialogTitle>
          <DialogDescription>
            We email you a 6-digit code to confirm the address.
          </DialogDescription>
        </DialogHeader>
        {step === "email" ? (
          <form
            className="flex min-w-0 flex-col gap-4 px-6 pb-4 max-sm:px-[12px] max-sm:pb-[12px]"
            onSubmit={(event) => {
              event.preventDefault()
              void sendCode()
            }}
          >
            <Field>
              <FieldLabel htmlFor="email-method-address">Email</FieldLabel>
              <Input
                autoComplete="email"
                id="email-method-address"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={email}
              />
            </Field>
            {error && (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            )}
            <DialogFooter className="-mx-6 mt-1 -mb-4 max-sm:-mx-[12px] max-sm:-mb-[12px] max-sm:p-[12px]">
              <Button disabled={busy || !email} type="submit">
                Send code
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <EmailCodeStep
            busy={busy}
            code={code}
            className="min-w-0 px-6 pb-4 max-sm:px-[12px] max-sm:pb-[12px]"
            email={email}
            error={error}
            onCodeChange={setCode}
            onDifferentEmail={() => {
              setStep("email")
              setCode("")
              setError(null)
              setResent(false)
            }}
            onResend={() => void sendCode(true)}
            onSubmitCode={connect}
            resent={resent}
            secondsLeft={secondsLeft}
            submitLabel="Connect"
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
