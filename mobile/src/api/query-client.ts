import { QueryClient } from "@tanstack/react-query"

import { ApiError } from "@/api/api-error"

const DAY_MS = 24 * 60 * 60 * 1000

// "online" would park a request until the network came back, so a load made
// offline would show an empty screen instead of an error. "always" runs the
// request and lets it fail, as it did before expo-network fed onlineManager.
// https://tanstack.com/query/latest/docs/framework/react/guides/network-mode
export const queryClient = new QueryClient({
  defaultOptions: {
    mutations: {
      networkMode: "always",
    },
    queries: {
      gcTime: DAY_MS,
      networkMode: "always",
      // A hidden screen keeps its query with no observer, and "always" is the
      // one mode that turns the reconnect refetch off by default.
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
