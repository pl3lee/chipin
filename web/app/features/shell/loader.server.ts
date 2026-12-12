import type {
  GroupBody,
  ListGroupsResponseBody,
  UnreadCountResponseBody,
} from "@chipin/core/generated/model"
import { fetchApi } from "~/lib/api.server"

export type ShellSnapshot = {
  fetchedAt: number
  groups: GroupBody[] | null
  unreadCount: number | null
}

const getJson = async <T>(
  request: Request,
  pathname: string
): Promise<T | null> => {
  try {
    const { response } = await fetchApi(request, {
      headers: { Accept: "application/json" },
      method: "GET",
      pathname,
    })
    if (!response.ok) {
      return null
    }

    return (await response.json()) as T
  } catch {
    return null
  }
}

export const loadShellSnapshot = async (
  request: Request
): Promise<ShellSnapshot> => {
  const [groups, unread] = await Promise.all([
    getJson<ListGroupsResponseBody>(request, "/v1/groups"),
    getJson<UnreadCountResponseBody>(request, "/v1/activity/unread-count"),
  ])

  return {
    fetchedAt: groups !== null && unread !== null ? Date.now() : 0,
    groups: groups?.groups ?? null,
    unreadCount: unread?.count ?? null,
  }
}
