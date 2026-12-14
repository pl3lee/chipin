import { useQueryClient } from "@tanstack/react-query"

import {
  getGetV1MeQueryKey,
  type getV1MeResponse,
  usePostV1MeOnboardingComplete,
} from "@/generated/api/client"
import {
  completionLanded,
  noteCompletionSent,
  sendCompletion,
} from "@/lib/onboarding"

import { reportOnce } from "@/telemetry/report"

import { clearOnboardingDone, getSession, markOnboardingDone } from "./store"

/**
 * Leaves the flow at once: the phone records the completion, the call is sent
 * without waiting, and the record goes when the server answers 204.
 */
export const useFinishOnboarding = (): ((
  me: { id: string } | null
) => void) => {
  const queryClient = useQueryClient()
  const complete = usePostV1MeOnboardingComplete()

  return (me: { id: string } | null) => {
    const origin = getSession().origin
    const sent =
      me === null || origin === null ? null : { origin, personId: me.id }

    if (sent !== null) {
      markOnboardingDone(sent.personId)
      noteCompletionSent(sent)
      void reportOnce(
        `onboarding\u0000${sent.origin}\u0000${sent.personId}`,
        "onboarding_completed"
      )
    }

    void sendCompletion(
      () => complete.mutateAsync(undefined),
      () => {
        const session = getSession()
        if (
          sent === null ||
          !completionLanded({
            done: session.onboardingDone,
            origin: session.origin,
            sent,
          })
        ) {
          return
        }
        clearOnboardingDone()
        queryClient.setQueryData<getV1MeResponse>(
          getGetV1MeQueryKey(),
          (previous) => {
            if (previous === undefined || previous.status !== 200) {
              return previous
            }
            return {
              ...previous,
              data: { ...previous.data, needs_onboarding: false },
            }
          }
        )
      }
    )
  }
}
