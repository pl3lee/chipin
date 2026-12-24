import type { Expense } from "@chipin/core/generated/model"
import { QueryClient } from "@tanstack/react-query"
import { expect, test } from "vitest"
import { getGetV1ExpensesByExpenseIdQueryKey } from "~/generated/api/client"
import { cacheRemovedReceipt, cacheSavedExpense } from "./use-expense-save"

const person = {
  avatar_url: "",
  email: null,
  id: "sam",
  is_deleted: false,
  is_placeholder: false,
  name: "Sam",
}

const previous: Expense = {
  category: "dining",
  comment_count: 2,
  conversion_id: null,
  created_at: "2026-12-18T15:00:00Z",
  created_by: person,
  currency: "CAD",
  date: "2026-12-18",
  deleted_at: null,
  description: "Dinner",
  extras_minor: 0,
  group_id: "friends",
  group_name: "Friends",
  id: "dinner",
  items: [],
  kind: "expense",
  my_effect_minor: 1714,
  notes: "",
  payers: [{ paid_minor: 3000, person }],
  rates_date: null,
  receipt_url: "/v1/expenses/dinner/receipt?v=old",
  recurring_schedule_id: null,
  repeat: "none",
  shares: [{ owed_minor: 1714, person, value: "4" }],
  split_method: "shares",
  total_minor: 3000,
  updated_at: "2026-12-20T15:00:00.000001Z",
  updated_by: person,
}
const saved: Expense = {
  ...previous,
  my_effect_minor: 1500,
  shares: [{ owed_minor: 1500, person, value: "" }],
  split_method: "equal",
  updated_at: "2026-12-20T15:00:00.000002Z",
}
const headers = new Headers()
const key = getGetV1ExpensesByExpenseIdQueryKey(saved.id)

test("publishes the saved detail after cancelling an in-flight read of the prior split", async () => {
  const client = new QueryClient()
  const priorResponse = { data: previous, headers, status: 200 as const }
  client.setQueryData(key, priorResponse)

  let releaseStaleResponse: ((value: typeof priorResponse) => void) | undefined
  const staleResponse = new Promise<typeof priorResponse>((resolve) => {
    releaseStaleResponse = resolve
  })
  let readSignal: AbortSignal | undefined
  const read = client.fetchQuery({
    queryKey: key,
    queryFn: ({ signal }) => {
      readSignal = signal
      return staleResponse
    },
  })
  const ignoredRead = read.catch(() => null)

  await cacheSavedExpense(client, saved, headers)
  expect(readSignal?.aborted).toBe(true)
  expect(client.getQueryData(key)).toEqual({
    data: saved,
    headers,
    status: 200,
  })
  releaseStaleResponse?.(priorResponse)
  await ignoredRead
  expect(client.getQueryData(key)?.data).toEqual(saved)
})

test("seeds the final receipt state on the exact expense key", async () => {
  const client = new QueryClient()
  const otherKey = getGetV1ExpensesByExpenseIdQueryKey("other")
  const other = { ...previous, id: "other" }
  client.setQueryData(otherKey, { data: other, headers, status: 200 })

  const withReceipt = {
    ...saved,
    receipt_url: "/v1/expenses/dinner/receipt?v=replaced",
  }
  await cacheSavedExpense(client, withReceipt, headers)
  expect(client.getQueryData(key)?.data).toEqual(withReceipt)

  const refreshed = { ...withReceipt, comment_count: 3 }
  client.setQueryData(key, { data: refreshed, headers, status: 200 })
  await cacheRemovedReceipt(client, saved.id)
  expect(client.getQueryData(key)?.data).toEqual({
    ...refreshed,
    receipt_url: null,
  })
  expect(client.getQueryData(otherKey)?.data).toEqual(other)
})

test("does not replace a newer detail from another save", async () => {
  const client = new QueryClient()
  const newer = { ...saved, updated_at: "2026-12-20T15:00:00.000003Z" }
  client.setQueryData(key, { data: newer, headers, status: 200 })

  await cacheSavedExpense(client, saved, headers)

  expect(client.getQueryData(key)?.data).toEqual(newer)
})
