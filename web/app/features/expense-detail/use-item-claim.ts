import type { Expense } from "@chipin/core/generated/model"
import {
  type ItemClaimChange,
  withItemClaim,
  withoutItemClaim,
} from "@chipin/core/item-claims"
import { useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { toast } from "sonner"

import { errorMessage } from "~/features/shell/error-message"
import {
  getGetV1ExpensesByExpenseIdQueryKey,
  type getV1ExpensesByExpenseIdResponse,
  useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId,
  usePostV1ExpensesByExpenseIdItemsByItemIdClaims,
} from "~/generated/api/client"

export type ItemClaim = {
  change: (change: ItemClaimChange) => Promise<void>
  pendingItemIds: readonly string[]
  saved: boolean
}

/** Saves claims on one expense in the order they are made, each line on its own. */
export function useItemClaim(expenseId: string, meId: string): ItemClaim {
  const queryClient = useQueryClient()
  const mutation = { scope: { id: `item-claims-${expenseId}` } }
  const claimItem = usePostV1ExpensesByExpenseIdItemsByItemIdClaims({
    mutation,
  })
  const unclaimItem =
    useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId({ mutation })
  const unsaved = useRef<readonly ItemClaimChange[]>([])
  const [pending, setPending] = useState<readonly ItemClaimChange[]>([])
  const [saved, setSaved] = useState(false)
  const [failed, setFailed] = useState(false)
  const queryKey = getGetV1ExpensesByExpenseIdQueryKey(expenseId)

  const setUnsaved = (changes: readonly ItemClaimChange[]) => {
    unsaved.current = changes
    setPending(changes)
  }

  const patch = (update: (expense: Expense) => Expense) =>
    queryClient.setQueryData<getV1ExpensesByExpenseIdResponse>(
      queryKey,
      (current) =>
        current?.status === 200
          ? { ...current, data: update(current.data) }
          : current
    )

  const change = async (next: ItemClaimChange) => {
    if (unsaved.current.some((other) => other.itemId === next.itemId)) {
      return
    }
    setUnsaved([...unsaved.current, next])
    setSaved(false)
    setFailed(false)
    await queryClient.cancelQueries({ queryKey })
    patch((expense) => withItemClaim(expense, next, meId))

    const settle = () =>
      setUnsaved(unsaved.current.filter((other) => other !== next))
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
      settle()
      if (response.status === 200) {
        patch(() =>
          unsaved.current.reduce(
            (current, other) => withItemClaim(current, other, meId),
            response.data
          )
        )
      }
      if (unsaved.current.length === 0) {
        setSaved(true)
      }
    } catch (error) {
      settle()
      patch((expense) => withoutItemClaim(expense, next, meId))
      setFailed(true)
      toast.error(errorMessage(error))
    }
    if (unsaved.current.length === 0) {
      await queryClient.invalidateQueries()
    }
  }

  return {
    change,
    pendingItemIds: pending.map((change) => change.itemId),
    saved: saved && !failed,
  }
}
