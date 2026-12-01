import { useQueryClient } from "@tanstack/react-query"

import { usePostV1MeOnboardingComplete } from "@/generated/api/client"

// useCompleteOnboarding finishes the flow on the server and answers whether it
// did. A failure is not thrown: the step decides what a person may do next.
export const useCompleteOnboarding = (): (() => Promise<boolean>) => {
  const queryClient = useQueryClient()
  const complete = usePostV1MeOnboardingComplete()

  return async () => {
    try {
      await complete.mutateAsync(undefined)
    } catch {
      return false
    }
    await queryClient.invalidateQueries()
    return true
  }
}
