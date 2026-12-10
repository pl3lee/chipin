import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"

import {
  getGetV1ExpensesByExpenseIdQueryKey,
  type getV1ExpensesByExpenseIdResponse,
  useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId,
  usePostV1ExpensesByExpenseIdItemsByItemIdClaims,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export type ItemClaimChange = {
  itemId: string
} & ({ claim: boolean; personId: string } | { everyone: true })

export type ItemClaim = {
  change: (change: ItemClaimChange) => Promise<void>
  pending: ItemClaimChange | null
}

const failureMessage = (error: unknown) =>
  error instanceof Error && error.message !== ""
    ? error.message
    : "Something went wrong. Please try again."

export function useItemClaim(expenseId: string): ItemClaim {
  const queryClient = useQueryClient()
  const claimItem = usePostV1ExpensesByExpenseIdItemsByItemIdClaims()
  const unclaimItem =
    useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId()
  const [pending, setPending] = useState<ItemClaimChange | null>(null)
  const queryKey = getGetV1ExpensesByExpenseIdQueryKey(expenseId)

  const writePeople = (itemId: string, personId: string, present: boolean) => {
    queryClient.setQueryData<getV1ExpensesByExpenseIdResponse>(
      queryKey,
      (current) => {
        if (current?.status !== 200) {
          return current
        }
        const body = current.data

        const items = (body.items ?? []).map((item) => {
          if (item.id !== itemId) {
            return item
          }
          const people = item.person_ids ?? []
          if (present) {
            return people.includes(personId)
              ? item
              : { ...item, person_ids: [...people, personId] }
          }
          return {
            ...item,
            person_ids: people.filter((id) => id !== personId),
          }
        })
        return { ...current, data: { ...body, items } }
      }
    )
  }

  const change = async (next: ItemClaimChange) => {
    setPending(next)
    await queryClient.cancelQueries({ queryKey })
    if ("personId" in next) {
      writePeople(next.itemId, next.personId, next.claim)
    }

    try {
      const response =
        "personId" in next && !next.claim
          ? await unclaimItem.mutateAsync({
              expenseId,
              itemId: next.itemId,
              personId: next.personId,
            })
          : await claimItem.mutateAsync({
              data:
                "personId" in next
                  ? { person_id: next.personId }
                  : { everyone: true },
              expenseId,
              itemId: next.itemId,
            })
      const saved = successData(response.data)
      if (saved) {
        queryClient.setQueryData(queryKey, { ...response, data: saved })
      }
      await queryClient.invalidateQueries()
    } catch (error) {
      toast.error(failureMessage(error))
      await queryClient.invalidateQueries({ queryKey })
    } finally {
      setPending(null)
    }
  }

  return { change, pending }
}
