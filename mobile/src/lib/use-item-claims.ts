import type { Expense, Item } from "@chipin/core/generated/model"
import {
  CLAIMS_DECLINED_NOTE,
  claimPrompt,
  type ItemClaimChange,
  withItemClaim,
  withoutItemClaim,
} from "@chipin/core/item-claims"
import { useQueryClient } from "@tanstack/react-query"
import * as Haptics from "expo-haptics"
import { useRef, useState } from "react"
import { AccessibilityInfo } from "react-native"

import {
  getGetV1ExpensesByExpenseIdQueryKey,
  type getV1ExpensesByExpenseIdResponse,
  useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId,
  usePostV1ExpensesByExpenseIdItemClaimsConfirm,
  usePostV1ExpensesByExpenseIdItemsByItemIdClaims,
} from "@/generated/api/client"

import { successData } from "./api-response"
import { describeError } from "./errors"

export type ClaimTarget =
  | { claim: boolean; personId: string }
  | { everyone: true }

export type ItemClaims = {
  clearError: () => void
  change: (item: Item, target: ClaimTarget) => Promise<void>
  declineRest: () => Promise<void>
  declining: boolean
  error: { itemId: string | null; message: string } | null
  pendingItemIds: readonly string[]
  saved: boolean
}

/** Saves claims on one expense in the order they are made, each line on its own. */
export function useItemClaims(expenseId: string, meId: string): ItemClaims {
  const queryClient = useQueryClient()
  const mutation = { scope: { id: `item-claims-${expenseId}` } }
  const claimItem = usePostV1ExpensesByExpenseIdItemsByItemIdClaims({
    mutation,
  })
  const unclaimItem =
    useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId({ mutation })
  const decline = usePostV1ExpensesByExpenseIdItemClaimsConfirm({ mutation })
  const unsaved = useRef<readonly ItemClaimChange[]>([])
  const [pending, setPending] = useState<readonly ItemClaimChange[]>([])
  const [saved, setSaved] = useState(false)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<ItemClaims["error"]>(null)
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

  const change = async (item: Item, target: ClaimTarget) => {
    if (
      decline.isPending ||
      unsaved.current.some((other) => other.itemId === item.id)
    ) {
      return
    }
    const next: ItemClaimChange = { ...target, itemId: item.id }
    setUnsaved([...unsaved.current, next])
    setSaved(false)
    setFailed(false)
    setError(null)
    void Haptics.selectionAsync()
    await queryClient.cancelQueries({ queryKey })
    patch((expense) => withItemClaim(expense, next, meId))

    const settle = () =>
      setUnsaved(unsaved.current.filter((other) => other !== next))
    try {
      const response =
        "personId" in target && !target.claim
          ? await unclaimItem.mutateAsync({
              expenseId,
              itemId: item.id,
              personId: target.personId,
            })
          : await claimItem.mutateAsync({
              data:
                "personId" in target
                  ? { person_id: target.personId }
                  : { everyone: true },
              expenseId,
              itemId: item.id,
            })
      settle()
      const expense = successData(response.data)
      if (expense) {
        patch(() =>
          unsaved.current.reduce(
            (current, other) => withItemClaim(current, other, meId),
            expense
          )
        )
      }
      if (unsaved.current.length === 0) {
        setSaved(true)
        AccessibilityInfo.announceForAccessibility("Saved")
      }
    } catch (caught) {
      settle()
      patch((expense) => withoutItemClaim(expense, next, meId))
      setFailed(true)
      setError({
        itemId: item.id,
        message: `Could not update ${item.name}. ${describeError(caught)}`,
      })
    }
    if (unsaved.current.length === 0) {
      void queryClient.invalidateQueries()
    }
  }

  const declineRest = async () => {
    if (decline.isPending || unsaved.current.length > 0) {
      return
    }
    setSaved(false)
    setFailed(false)
    setError(null)
    try {
      await decline.mutateAsync({ expenseId })
      patch((expense) => {
        const next = { ...expense, needs_item_claim_confirmation: false }
        AccessibilityInfo.announceForAccessibility(
          claimPrompt(next, meId) === "declined"
            ? CLAIMS_DECLINED_NOTE
            : "Saved"
        )
        return next
      })
      setSaved(true)
      void queryClient.invalidateQueries()
    } catch (caught) {
      setError({
        itemId: null,
        message: `Could not save that. ${describeError(caught)}`,
      })
    }
  }

  return {
    change,
    clearError: () => setError(null),
    declineRest,
    declining: decline.isPending,
    error,
    pendingItemIds: pending.map((change) => change.itemId),
    saved: saved && !failed,
  }
}
