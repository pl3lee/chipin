import { useMemo } from "react"

import {
  useGetV1Groups,
  useGetV1Me,
  useGetV1People,
} from "@/generated/api/client"
import type { Person } from "@/generated/api/model"
import { successData } from "@/lib/api-response"

export type EditorPerson = {
  email: string | null
  id: string
  isDeleted: boolean
  isPlaceholder: boolean
  name: string
}

export type EditorGroupMember = EditorPerson & {
  weight: number | null
}

export type EditorGroup = {
  currency: string
  id: string
  members: EditorGroupMember[]
  name: string
}

export const toEditorPerson = (person: Person): EditorPerson => ({
  email: person.email ?? null,
  id: person.id,
  isDeleted: person.is_deleted,
  isPlaceholder: person.is_placeholder,
  name: person.name,
})

export const useEditorDirectory = (query: string) => {
  const meQuery = useGetV1Me()
  const groupsQuery = useGetV1Groups({ include_archived: false })
  const peopleQuery = useGetV1People(
    query.trim() === "" ? undefined : { q: query.trim() }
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
    people,
    peopleLoading: peopleQuery.isFetching,
  }
}
