import { QueryClient } from "@tanstack/react-query"

import { ApiError } from "@/api/api-error"

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status < 500) {
          return false
        }
        return failureCount < 2
      },
      staleTime: 15_000,
    },
  },
})
