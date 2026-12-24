import type { QueryClient } from "@tanstack/react-query"

import { getGetV1MeQueryKey } from "@/generated/api/client"

export const refreshProfileAfterPhoto = (
  queryClient: QueryClient
): Promise<void> =>
  queryClient.invalidateQueries(
    { queryKey: getGetV1MeQueryKey(), refetchType: "all" },
    { throwOnError: true }
  )

export const retryProfilePhotoRefresh = (
  queryClient: QueryClient
): Promise<void> =>
  queryClient.refetchQueries(
    { queryKey: getGetV1MeQueryKey(), type: "all" },
    { throwOnError: true }
  )
