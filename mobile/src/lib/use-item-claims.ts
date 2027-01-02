import type { Expense, Item } from "@chipin/core/generated/model"
import {
  CLAIMS_DECLINED_NOTE,
  type ClaimSaves,
  claimPrompt,
  finishClaim,
  type ItemClaimChange,
  isSavingLine,
  noClaimSaves,
  startClaim,
  withPendingClaims,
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
  change: (item: Item, target: ClaimTarget) => Promise<void>
  clearErrors: () => void
  declineRest: () => Promise<void>
  declining: boolean
  errors: string | null
  expense: Expense | null
  saves: ClaimSaves
}

/** Saves claims on one expense in the order they are made, each line on its own. */
export function useItemClaims(
  confirmed: Expense | null,
  expenseId: string,
  meId: string
): ItemClaims {
  const queryClient = useQueryClient()
  const mutation = { scope: { id: `item-claims-${expenseId}` } }
  const claimItem = usePostV1ExpensesByExpenseIdItemsByItemIdClaims({
    mutation,
  })
  const unclaimItem =
    useDeleteV1ExpensesByExpenseIdItemsByItemIdClaimsByPersonId({ mutation })
  const decline = usePostV1ExpensesByExpenseIdItemClaimsConfirm({ mutation })
  const latest = useRef(noClaimSaves)
  const [saves, setSaves] = useState(noClaimSaves)
  const [errorsSeen, setErrorsSeen] = useState(false)
  const queryKey = getGetV1ExpensesByExpenseIdQueryKey(expenseId)

  const update = (next: ClaimSaves) => {
    latest.current = next
    setSaves(next)
  }

  const fail = (next: ClaimSaves) => {
    setErrorsSeen(false)
    update(next)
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

  const change = async (item: Item, target: ClaimTarget) => {
    if (decline.isPending || isSavingLine(latest.current, item.id)) {
      return
    }
    const next: ItemClaimChange = { ...target, itemId: item.id }
    update(startClaim(latest.current, next))
    void Haptics.selectionAsync()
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
      const expense = successData(response.data)
      if (expense) {
        await confirm(() => expense)
      }
      update(finishClaim(latest.current, next))
      if (latest.current.saved) {
        AccessibilityInfo.announceForAccessibility("Saved")
      }
    } catch (caught) {
      fail(
        finishClaim(latest.current, next, {
          itemId: item.id,
          message: `Could not update ${item.name}. ${describeError(caught)}`,
        })
      )
    }
    if (latest.current.pending.length === 0) {
      void queryClient.invalidateQueries()
    }
  }

  const declineRest = async () => {
    if (!confirmed || decline.isPending || latest.current.pending.length > 0) {
      return
    }
    update(noClaimSaves)
    try {
      await decline.mutateAsync({ expenseId })
    } catch (caught) {
      fail({
        ...noClaimSaves,
        failures: [
          {
            itemId: null,
            message: `Could not save that. ${describeError(caught)}`,
          },
        ],
      })
      return
    }
    const answered = { needs_item_claim_confirmation: false }
    await confirm((expense) => ({ ...expense, ...answered }))
    update({ ...noClaimSaves, saved: true })
    AccessibilityInfo.announceForAccessibility(
      claimPrompt({ ...confirmed, ...answered }, meId) === "declined"
        ? CLAIMS_DECLINED_NOTE
        : "Saved"
    )
    void queryClient.invalidateQueries()
  }

  return {
    change,
    clearErrors: () => setErrorsSeen(true),
    declineRest,
    declining: decline.isPending,
    errors:
      errorsSeen || saves.failures.length === 0
        ? null
        : saves.failures.map((failure) => failure.message).join("\n"),
    expense: confirmed && withPendingClaims(confirmed, saves, meId),
    saves,
  }
}
