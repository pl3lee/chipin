import {
  DISCARD_GROUP_DESCRIPTION,
  DISCARD_GROUP_TITLE,
} from "@chipin/core/discard-group"
import {
  DISCARD_PROFILE_DESCRIPTION,
  DISCARD_PROFILE_TITLE,
} from "@chipin/core/profile-discard"
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useState,
} from "react"
import { type BlockerFunction, useBlocker } from "react-router"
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
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"

export const DISCARD_PAYMENT_TITLE = "Discard this payment?"
export const DISCARD_PAYMENT_DESCRIPTION =
  "The amount and note you entered will not be saved."

const draftOrder = ["payment", "profile", "group"] as const
type Draft = (typeof draftOrder)[number]
type Guard = {
  check: (
    navigation: Parameters<BlockerFunction>[0]
  ) => "discard" | "locked" | false
  discard: () => void
}

const copy = {
  payment: {
    title: DISCARD_PAYMENT_TITLE,
    description: DISCARD_PAYMENT_DESCRIPTION,
  },
  profile: {
    title: DISCARD_PROFILE_TITLE,
    description: DISCARD_PROFILE_DESCRIPTION,
  },
  group: {
    title: DISCARD_GROUP_TITLE,
    description: DISCARD_GROUP_DESCRIPTION,
  },
}

export function createDraftNavigation() {
  const guards = new Map<Draft, Guard>()
  let pending: { draft: Draft; discard: () => void }[] = []
  let confirmed = 0

  const cancel = () => {
    pending = []
    confirmed = 0
  }

  const prompt = () => pending[confirmed]?.draft ?? null

  return {
    register(draft: Draft, guard: Guard) {
      guards.set(draft, guard)
      return () => {
        if (guards.get(draft) === guard) {
          guards.delete(draft)
        }
      }
    },
    shouldBlock(navigation: Parameters<BlockerFunction>[0]) {
      cancel()
      for (const draft of draftOrder) {
        const guard = guards.get(draft)
        if (!guard) {
          continue
        }
        const decision = guard.check(navigation)
        if (decision === "locked") {
          cancel()
          return true
        }
        if (decision === "discard") {
          pending.push({ draft, discard: guard.discard })
        }
      }
      return pending.length > 0
    },
    prompt,
    cancel,
    confirm(proceed: () => void) {
      if (!prompt()) {
        return null
      }
      confirmed++
      const next = prompt()
      if (next) {
        return next
      }
      const accepted = pending
      cancel()
      for (const guard of accepted) {
        guard.discard()
      }
      proceed()
      return null
    },
  }
}

const DraftNavigationContext = createContext<ReturnType<
  typeof createDraftNavigation
> | null>(null)

export function useDraftNavigationGuard(
  draft: Draft,
  check: Guard["check"],
  discard: Guard["discard"]
) {
  const navigation = useContext(DraftNavigationContext)
  useLayoutEffect(
    () => navigation?.register(draft, { check, discard }),
    [navigation, draft, check, discard]
  )
}

export function DraftNavigationProvider({ children }: { children: ReactNode }) {
  const [navigation] = useState(createDraftNavigation)
  const blocker = useBlocker(navigation.shouldBlock)
  const [draft, setDraft] = useState<Draft | null>(null)

  useLayoutEffect(() => {
    if (blocker.state !== "blocked") {
      setDraft(null)
      return
    }
    const next = navigation.prompt()
    setDraft(next)
    if (!next) {
      blocker.reset()
    }
  }, [blocker, navigation])

  return (
    <DraftNavigationContext.Provider value={navigation}>
      {children}
      {draft && blocker.state === "blocked" ? (
        <AlertDialog
          key={draft}
          onOpenChange={(open) => {
            if (!open) {
              navigation.cancel()
              blocker.reset()
            }
          }}
          open
        >
          <AlertDialogContent onKeyDown={stopHotkeyPropagation}>
            <AlertDialogHeader>
              <AlertDialogTitle>{copy[draft].title}</AlertDialogTitle>
              <AlertDialogDescription>
                {copy[draft].description}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-white hover:bg-destructive/90"
                onClick={() => setDraft(navigation.confirm(blocker.proceed))}
              >
                Discard
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </DraftNavigationContext.Provider>
  )
}
