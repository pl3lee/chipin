import { useQueryClient } from "@tanstack/react-query"

import {
  getGetV1MeQueryKey,
  type getV1MeResponse,
  usePostV1MeOnboardingComplete,
} from "@/generated/api/client"
import { sendCompletion } from "@/lib/onboarding"

import { clearOnboardingDone, markOnboardingDone } from "./store"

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
    if (me !== null) {
      markOnboardingDone(me.id)
    }
    void sendCompletion(
      () => complete.mutateAsync(undefined),
      () => {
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
