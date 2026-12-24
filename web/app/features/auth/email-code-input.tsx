import { cleanSignInCode } from "@chipin/core/email-sign-in"
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { Field, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"

type CountdownStore = {
  listeners: Set<() => void>
  remaining: number
  timer: number | undefined
}

const notifyCountdown = (store: CountdownStore) => {
  for (const listener of store.listeners) {
    listener()
  }
}

const clearCountdownTimer = (store: CountdownStore) => {
  if (store.timer !== undefined) {
    window.clearTimeout(store.timer)
    store.timer = undefined
  }
}

const scheduleCountdownTick = (store: CountdownStore) => {
  store.timer = window.setTimeout(() => {
    store.timer = undefined
    store.remaining = Math.max(0, store.remaining - 1)
    notifyCountdown(store)
    if (store.listeners.size > 0 && store.remaining > 0) {
      scheduleCountdownTick(store)
    }
  }, 1000)
}

export function useEmailCodeCountdown(duration = 60) {
  const [store] = useState<CountdownStore>(() => ({
    listeners: new Set(),
    remaining: 0,
    timer: undefined,
  }))
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      store.listeners.add(onStoreChange)
      return () => {
        store.listeners.delete(onStoreChange)
        if (store.listeners.size === 0) {
          clearCountdownTimer(store)
        }
      }
    },
    [store]
  )
  const startCountdown = useCallback(() => {
    clearCountdownTimer(store)
    store.remaining = duration
    notifyCountdown(store)
    if (store.listeners.size > 0) {
      scheduleCountdownTick(store)
    }
  }, [duration, store])
  const secondsLeft = useSyncExternalStore(
    subscribe,
    () => store.remaining,
    () => 0
  )
  return { secondsLeft, startCountdown }
}

type Props = {
  value: string
  onChange: (value: string) => void
  onComplete: (value: string) => void
  readOnly?: boolean
  error?: string | null
}

export function EmailCodeInput({
  value,
  onChange,
  onComplete,
  readOnly,
  error,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const errorId = useId()

  useLayoutEffect(() => {
    const field = input.current
    const group = feedback.current
    if (!error || readOnly || !field || !group) return

    field.focus({ preventScroll: true })
    field.select()

    const dialog = field.closest('[data-slot="dialog-content"]')
    const dialogBounds = dialog?.getBoundingClientRect()
    const top = Math.max(0, dialogBounds?.top ?? 0)
    const bottom = Math.min(
      window.innerHeight,
      dialogBounds?.bottom ?? window.innerHeight
    )
    const groupBounds = group.getBoundingClientRect()
    const target = groupBounds.height <= bottom - top ? group : field
    const bounds =
      target === group ? groupBounds : field.getBoundingClientRect()

    if (bounds.top < top || bounds.bottom > bottom) {
      target.scrollIntoView({
        behavior: "instant",
        block: "nearest",
        inline: "nearest",
      })
    }
  }, [error, readOnly])

  const clean = (next: string) => {
    const digits = cleanSignInCode(next)
    onChange(digits)
    if (digits.length === 6 && digits !== value) onComplete(digits)
  }

  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor="email-code">Code</FieldLabel>
      <div className="flex flex-col gap-5" ref={feedback}>
        <Input
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
          autoComplete="one-time-code"
          readOnly={readOnly}
          id="email-code"
          inputMode="numeric"
          maxLength={6}
          onChange={(event) => clean(event.target.value)}
          onPaste={(event) => {
            event.preventDefault()
            if (!readOnly) clean(event.clipboardData.getData("text"))
          }}
          ref={input}
          value={value}
        />
        {error && (
          <p className="text-destructive text-sm" id={errorId} role="alert">
            {error}
          </p>
        )}
      </div>
    </Field>
  )
}
