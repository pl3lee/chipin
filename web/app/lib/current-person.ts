import type {
  MeResponseBody,
  UpdateMeRequestBody,
} from "@chipin/core/generated/model"
import type { QueryClient } from "@tanstack/react-query"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback } from "react"
import { useRevalidator } from "react-router"
import { getGetV1MeQueryKey, getV1Me, patchV1Me } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export type CurrentPerson = MeResponseBody

export type CurrentPersonUpdate = UpdateMeRequestBody

export type CurrentPersonRefresh = {
  queryClient: QueryClient
  revalidate: () => Promise<void>
}

/**
 * Saves the signed-in person and refreshes every reader of them: the React
 * Query `me` query that the expense editor takes its default currency from,
 * then the router loaders that feed the shell and the settings screen.
 */
export const updateCurrentPerson = async (
  update: CurrentPersonUpdate,
  { queryClient, revalidate }: CurrentPersonRefresh
): Promise<CurrentPerson> => {
  const response = await patchV1Me(update)
  const person = successData(response.data)

  if (!person) {
    throw new Error("Your changes were not saved. Try again.")
  }

  // A GET /v1/me already in flight would land after this write and put the
  // person saved before it back into the cache.
  await queryClient.cancelQueries({ queryKey: getGetV1MeQueryKey() })
  queryClient.setQueryData(getGetV1MeQueryKey(), {
    data: person,
    headers: response.headers,
    status: 200,
  })
  await revalidate()

  return person
}

/** Reads the signed-in person again and keeps both readers on the fresh answer. */
export const reloadCurrentPerson = async ({
  queryClient,
  revalidate,
}: CurrentPersonRefresh): Promise<CurrentPerson> => {
  const response = await getV1Me()
  const person = successData(response.data)

  if (!person) {
    throw new Error("Your profile could not be loaded. Try again.")
  }

  await queryClient.cancelQueries({ queryKey: getGetV1MeQueryKey() })
  queryClient.setQueryData(getGetV1MeQueryKey(), {
    data: person,
    headers: response.headers,
    status: 200,
  })
  await revalidate()

  return person
}

/** The update a component calls; it cannot refresh only one of the two readers. */
export const useUpdateCurrentPerson = () => {
  const queryClient = useQueryClient()
  const revalidator = useRevalidator()

  return useCallback(
    (update: CurrentPersonUpdate) =>
      updateCurrentPerson(update, {
        queryClient,
        revalidate: () => revalidator.revalidate(),
      }),
    [queryClient, revalidator]
  )
}
