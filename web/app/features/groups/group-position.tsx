import { displayName } from "@chipin/core/person"
import { Link } from "react-router"
import { Money } from "~/components/money"

import { type DebtLine, debtInvolving } from "./group-balance"

export type GroupPositionProps = {
  debts: readonly DebtLine[]
  groupId: string
  meId: string
}

const MAX_SENTENCES = 3

export function GroupPosition({ debts, groupId, meId }: GroupPositionProps) {
  const mine = debtInvolving(debts, meId)

  if (mine.length === 0) {
    return (
      <p className="mt-4 text-muted-foreground text-sm">
        You&apos;re settled up in this group.
      </p>
    )
  }

  const visible = mine.slice(0, MAX_SENTENCES)
  const hiddenCount = mine.length - visible.length

  return (
    <ul className="mt-4 grid gap-1 text-base">
      {visible.map((debt) => {
        const iOwe = debt.from.id === meId
        const counterpart = iOwe ? debt.to : debt.from

        return (
          <li key={`${debt.from.id}-${debt.to.id}-${debt.currency}`}>
            <span className="text-muted-foreground">
              {iOwe ? "You owe " : ""}
            </span>
            <span className="font-medium">
              {displayName(counterpart, meId)}
            </span>
            <span className="text-muted-foreground">
              {iOwe ? " " : " owes you "}
            </span>
            <Money
              amountMinor={debt.amountMinor}
              currency={debt.currency}
              tone={iOwe ? "owe" : "owed"}
            />
          </li>
        )
      })}
      {hiddenCount > 0 ? (
        <li>
          <Link
            className="text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
            to={`/app/groups/${groupId}/balances`}
          >
            and {hiddenCount} more
          </Link>
        </li>
      ) : null}
    </ul>
  )
}
