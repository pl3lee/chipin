import type { Expense } from "@chipin/core/generated/model"
import {
  type ClaimSaves,
  finishClaim,
  type ItemClaimChange,
  isSavingLine,
  noClaimSaves,
  startClaim,
  withPendingClaims,
} from "@chipin/core/item-claims"
import { useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { toast } from "sonner"

import { errorMessage } from "~/features/shell/error-message"
import {
  getGetV1ExpensesByExpenseIdQueryKey,
  type getV1ExpensesByExpenseIdResponse,
  useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId,
  useGetV1ExpensesByExpenseId,
  usePostV1ExpensesByExpenseIdItemClaimsConfirm,
  usePostV1ExpensesByExpenseIdItemsByItemIdClaims,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export type ItemClaim = {
  change: (change: ItemClaimChange) => Promise<void>
  declineError: string | null
  /** `onAccepted` runs while the decline control is still on the page. */
  declineRest: (onAccepted: () => void) => Promise<void>
  declining: boolean
  expense: Expense
  saves: ClaimSaves
}

/** Saves claims on one expense in the order they are made, each line on its own. */
export function useItemClaim(loaded: Expense, meId: string): ItemClaim {
  const expenseId = loaded.id
  const queryClient = useQueryClient()
  const cached = useGetV1ExpensesByExpenseId(expenseId, {
    query: { enabled: false },
  })
  const confirmed = successData(cached.data?.data) ?? loaded
  const mutation = { scope: { id: `item-claims-${expenseId}` } }
  const claimItem = usePostV1ExpensesByExpenseIdItemsByItemIdClaims({
    mutation,
  })
  const unclaimItem =
    useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId({ mutation })
  const decline = usePostV1ExpensesByExpenseIdItemClaimsConfirm({ mutation })
  const latest = useRef(noClaimSaves)
  const [saves, setSaves] = useState(noClaimSaves)
  const queryKey = getGetV1ExpensesByExpenseIdQueryKey(expenseId)

  const update = (next: ClaimSaves) => {
    latest.current = next
    setSaves(next)
  }

  const confirm = async (next: (expense: Expense) => Expense) => {
    await queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData<getV1ExpensesByExpenseIdResponse>(
      queryKey,
      (current) =>
        current?.status === 200
          ? { ...current, data: next(current.data) }
          : current
    )
  }

  const change = async (next: ItemClaimChange) => {
    if (decline.isPending || isSavingLine(latest.current, next.itemId)) {
      return
    }
    decline.reset()
    update(startClaim(latest.current, next))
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
      const expense = successData(response.data)
      if (expense) {
        await confirm(() => expense)
      }
      update(finishClaim(latest.current, next))
    } catch (error) {
      const message = errorMessage(error)
      update(
        finishClaim(latest.current, next, { itemId: next.itemId, message })
      )
      toast.error(message)
    }
    if (latest.current.pending.length === 0) {
      void queryClient.invalidateQueries()
    }
  }

  const declineRest = async (onAccepted: () => void) => {
    if (decline.isPending || latest.current.pending.length > 0) {
      return
    }
    update(noClaimSaves)
    try {
      await decline.mutateAsync({ expenseId })
    } catch {
      return
    }
    onAccepted()
    await confirm((expense) => ({
      ...expense,
      needs_item_claim_confirmation: false,
    }))
    update({ ...noClaimSaves, saved: true })
    void queryClient.invalidateQueries()
  }

  return {
    change,
    declineError: decline.isError ? errorMessage(decline.error) : null,
    declineRest,
    declining: decline.isPending,
    expense: withPendingClaims(confirmed, saves, meId),
    saves,
  }
}
