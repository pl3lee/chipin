import { type EditorPerson, toEditorPerson } from "@chipin/core/person"
import { useMemo } from "react"
import {
  useGetV1Groups,
  useGetV1Me,
  useGetV1People,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export type EditorGroupMember = EditorPerson & {
  weight: number | null
}

export type EditorGroup = {
  archivedAt: string | null
  currency: string
  id: string
  members: EditorGroupMember[]
  name: string
}

export const useEditorDirectory = (query: string) => {
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { subscribed } }
  )
  const peopleQuery = useGetV1People(
    query.trim() === "" ? undefined : { q: query.trim() },
    { query: { subscribed } }
  )

  const me = useMemo<EditorPerson | null>(() => {
    const body = successData(meQuery.data?.data)
    return body
      ? {
          email: body.email ?? null,
          id: body.id,
          isDeleted: body.is_deleted,
          isPlaceholder: body.is_placeholder,
          name: body.name,
        }
      : null
  }, [meQuery.data])

  const groups = useMemo<EditorGroup[]>(
    () =>
      (successData(groupsQuery.data?.data)?.groups ?? []).map((group) => ({
        archivedAt: group.archived_at,
        currency: group.default_currency,
        id: group.id,
        members: (group.members ?? []).map((member) => ({
          email: member.email ?? null,
          id: member.id,
          isDeleted: member.is_deleted,
          isPlaceholder: member.is_placeholder,
          name: member.name,
          weight: member.default_weight ?? null,
        })),
        name: group.name,
      })),
    [groupsQuery.data]
  )

  const people = useMemo<EditorPerson[]>(
    () =>
      (successData(peopleQuery.data?.data)?.people ?? []).map(toEditorPerson),
    [peopleQuery.data]
  )

  const directory = useMemo(() => {
    const map: Record<string, EditorPerson> = {}
    if (me) {
      map[me.id] = me
    }
    for (const group of groups) {
      for (const member of group.members) {
        map[member.id] = member
      }
    }
    for (const person of people) {
      map[person.id] = person
    }
    return map
  }, [groups, me, people])

  return {
    directory,
    groups,
    isLoading: meQuery.isLoading || groupsQuery.isLoading,
    me,
    myCurrency: successData(meQuery.data?.data)?.default_currency ?? null,
    people,
    peopleLoading: peopleQuery.isFetching,
  }
}
