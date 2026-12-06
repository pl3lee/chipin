import { useMemo } from "react"

import {
  useGetV1Groups,
  useGetV1Me,
  useGetV1People,
} from "~/generated/api/client"
import type { Expense, Person } from "~/generated/api/model"
import { successData } from "~/lib/api-response"

export type EditorPerson = {
  id: string
  name: string
  email: string | null
  isDeleted: boolean
  isPlaceholder: boolean
}

export type EditorGroupMember = EditorPerson & {
  weight: number | null
}

export type EditorGroup = {
  id: string
  name: string
  currency: string
  members: EditorGroupMember[]
}

export const toEditorPerson = (person: Person): EditorPerson => ({
  email: person.email ?? null,
  id: person.id,
  isDeleted: person.is_deleted,
  isPlaceholder: person.is_placeholder,
  name: person.name,
})

export function useEditorDirectory(query: string) {
  const meQuery = useGetV1Me()
  const groupsQuery = useGetV1Groups({ include_archived: false })
  const peopleQuery = useGetV1People({
    q: query.trim() === "" ? undefined : query.trim(),
  })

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
    myCurrency: successData(meQuery.data?.data)?.default_currency ?? null,
    people,
    peopleLoading: peopleQuery.isFetching,
  }
}

// expensePeople is the directory an edit needs: a deleted person can still be on
// an expense that shares no group with the viewer, and search leaves them out.
export const expensePeople = (expense: Expense): EditorPerson[] => {
  const map: Record<string, EditorPerson> = {}
  const add = (person: Person) => {
    map[person.id] = toEditorPerson(person)
  }
  for (const payer of expense.payers ?? []) {
    add(payer.person)
  }
  for (const share of expense.shares ?? []) {
    add(share.person)
  }
  add(expense.created_by)
  add(expense.updated_by)

  return Object.values(map)
}
