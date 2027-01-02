import { always, eventually, now } from "@antithesishq/bombadil"
import { isAction } from "@antithesishq/bombadil/actions"
import { actions, extract, weighted } from "@antithesishq/bombadil/browser"
import {
  clicks,
  inputs,
  navigation,
  scroll,
  viewports,
} from "@antithesishq/bombadil/browser/defaults/actions"
import type {
  BalancesResponseBody,
  GroupBalancesResponseBody,
  MoneyBody,
} from "@chipin/core/generated/model"

export {
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties"

type Snapshot<T> = { body: T | null; pending: boolean }

type ProbedWindow = Window & {
  balancesSnapshot?: Snapshot<BalancesResponseBody>
  groupSnapshots?: Record<string, Snapshot<GroupBalancesResponseBody>>
}

// Bombadil pauses the page while an extractor runs, so a request cannot finish
// inside one. Each call returns the last finished response and asks for a new one.
const refresh = <T>(window: Window, path: string, snapshot: Snapshot<T>) => {
  if (!snapshot.pending) {
    snapshot.pending = true
    window
      .fetch(path)
      .then(async (response) => {
        if (response.ok) {
          snapshot.body = (await response.json()) as T
        }
      })
      .catch(() => undefined)
      .finally(() => {
        snapshot.pending = false
      })
  }
  return snapshot.body
}

const sumByCurrency = (amounts: MoneyBody[]) => {
  const sums = new Map<string, number>()
  for (const { amount_minor, currency } of amounts) {
    sums.set(currency, (sums.get(currency) ?? 0) + amount_minor)
  }
  return sums
}

const differences = (left: MoneyBody[], right: MoneyBody[]) => {
  const leftSums = sumByCurrency(left)
  const rightSums = sumByCurrency(right)
  return [...new Set([...leftSums.keys(), ...rightSums.keys()])]
    .filter(
      (currency) =>
        (leftSums.get(currency) ?? 0) !== (rightSums.get(currency) ?? 0)
    )
    .map(
      (currency) =>
        `${currency}: ${leftSums.get(currency) ?? 0} != ${rightSums.get(currency) ?? 0}`
    )
}

const balances = extract((state) => {
  const window = state.window as ProbedWindow
  window.balancesSnapshot ??= { body: null, pending: false }
  const body = refresh(window, "/v1/balances?probe=1", window.balancesSnapshot)
  const friends = body?.friends ?? []
  return {
    breakdown: friends.flatMap((friend) =>
      differences(friend.balances ?? [], [
        ...(friend.groups ?? []).flatMap((group) => group.balances ?? []),
        ...(friend.direct ?? []),
      ])
    ),
    read: body !== null,
    totals: differences(
      (body?.totals ?? []).map(({ currency, net_minor }) => ({
        amount_minor: net_minor,
        currency,
      })),
      friends.flatMap((friend) => friend.balances ?? [])
    ),
  }
})

const groupBalances = extract((state) => {
  const window = state.window as ProbedWindow
  const groupId = /^\/app\/groups\/([0-9a-f-]{36})/.exec(
    window.location.pathname
  )?.[1]
  if (!groupId) {
    return { onGroupPage: false, read: false, residue: [] }
  }
  window.groupSnapshots ??= {}
  window.groupSnapshots[groupId] ??= { body: null, pending: false }
  const body = refresh(
    window,
    `/v1/groups/${groupId}/balances?probe=1`,
    window.groupSnapshots[groupId]
  )
  return {
    onGroupPage: true,
    read: body !== null,
    residue: differences(
      (body?.members ?? []).flatMap((member) => member.balances ?? []),
      []
    ),
  }
})

const brokenText = extract(
  (state) =>
    state.document.body?.innerText.match(
      /.{0,20}\b(?:NaN|Infinity|undefined)\b/g
    ) ?? []
)

// The browser stops recording requests once its buffer is full, so each read
// empties it.
const serverErrors = extract((state) => {
  const { performance } = state.window
  const failed = performance
    .getEntriesByType("resource")
    .filter(
      (entry) =>
        entry instanceof PerformanceResourceTiming &&
        entry.responseStatus >= 500
    )
    .map((entry) => entry.name)
  performance.clearResourceTimings()
  return failed
})

const SMALLEST_SUPPORTED_WIDTH = 320

const horizontalOverflow = extract((state) => {
  const width = state.window.innerWidth
  const layoutSettling =
    state.lastAction !== null && isAction(state.lastAction, "SetViewport")
  return layoutSettling || width < SMALLEST_SUPPORTED_WIDTH
    ? 0
    : state.document.documentElement.scrollWidth - width
})

export const noServerErrors = always(() => serverErrors.current.length === 0)
export const balancesAreRead = eventually(() => balances.current.read).within(
  20,
  "seconds"
)
export const groupBalancesAreRead = now(
  () => groupBalances.current.onGroupPage
).implies(eventually(() => groupBalances.current.read).within(20, "seconds"))
export const totalsEqualSumOfFriends = always(
  () => balances.current.totals.length === 0
)
export const friendBalanceEqualsBreakdown = always(
  () => balances.current.breakdown.length === 0
)
export const groupNetsSumToZero = always(
  () => groupBalances.current.residue.length === 0
)
export const textIsWellFormed = always(() => brokenText.current.length === 0)
export const pageFitsViewport = always(() => horizontalOverflow.current <= 1)

const amountFocused = extract((state) => {
  const element = state.document.activeElement
  return element instanceof HTMLInputElement && element.inputMode === "decimal"
})

const conversionOpen = extract((state) =>
  [...state.document.querySelectorAll('[role="dialog"] h2')].some((heading) =>
    heading.textContent?.startsWith("Convert")
  )
)

const amounts = actions(() => [
  { TypeText: { text: { Regexp: "[1-9][0-9]{0,4}(\\.[0-9]{2})?" } } },
])

const clicksNamed = (pattern: RegExp, matches: boolean) =>
  clicks.filter((action) => {
    if (!isAction(action, "Click")) {
      return !matches
    }
    const { accessibleName, textContent } = action.Click.fingerprint
    return pattern.test(accessibleName ?? textContent ?? "") === matches
  })

// Deleting the signed-in account would end the run.
const safeClicks = clicksNamed(/delete (my )?account/i, false)
const ledgerClicks = clicksNamed(
  /^(save|record|settle|i had this|claim)/i,
  true
)
const conversionClicks = clicksNamed(/^(convert|preview)/i, true)

export const explore = weighted([
  [100, safeClicks.when(() => !conversionOpen.current)],
  [60, ledgerClicks],
  [1000, conversionClicks],
  [40, inputs.when(() => !amountFocused.current)],
  [80, amounts.when(amountFocused)],
  [10, navigation],
  [10, scroll],
  [5, viewports],
])
