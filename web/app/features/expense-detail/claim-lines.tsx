import { MoreHorizontal } from "lucide-react"

import { AvatarStack } from "~/components/avatar-stack"
import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import { Checkbox } from "~/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import {
  itemPeople,
  myShareMinor,
  unclaimedSummary,
} from "~/features/expenses/item-claims"
import { useGetV1Groups } from "~/generated/api/client"
import type { Expense, Item, Person } from "~/generated/api/model"
import { successData } from "~/lib/api-response"
import { displayName } from "~/lib/person-name"

import { useItemClaim } from "./use-item-claim"

export type ClaimLinesProps = {
  expense: Expense
  meId: string
  readOnly: boolean
}

type ClaimPerson = {
  id: string
  isPlaceholder: boolean
  name: string
}

const claimPerson = (person: Person): ClaimPerson => ({
  id: person.id,
  isPlaceholder: person.is_placeholder,
  name: person.name,
})

export function ClaimLines({ expense, meId, readOnly }: ClaimLinesProps) {
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const { change, pending } = useItemClaim(expense.id)

  const group = (successData(groupsQuery.data?.data)?.groups ?? []).find(
    (candidate) => candidate.id === expense.group_id
  )
  const items = expense.items ?? []
  const members: ClaimPerson[] = (group?.members ?? [])
    .filter(
      (member) =>
        !member.is_deleted ||
        items.some((item) => itemPeople(item).includes(member.id))
    )
    .map(claimPerson)

  const directory: Record<string, ClaimPerson> = {}
  for (const person of [
    ...(expense.payers ?? []).map((payer) => payer.person),
    ...(expense.shares ?? []).map((share) => share.person),
    expense.created_by,
    expense.updated_by,
  ]) {
    directory[person.id] = claimPerson(person)
  }
  for (const member of members) {
    directory[member.id] = member
  }

  const summary = unclaimedSummary(expense, meId)

  return (
    <section className="space-y-2">
      <h3 className="font-medium text-sm">Items</h3>
      {summary ? (
        <p className="min-h-8 text-muted-foreground text-xs">{summary}</p>
      ) : null}
      <ul className="space-y-1.5">
        {items.map((item) => (
          <ClaimLine
            claimants={itemPeople(item).map(
              (personId) =>
                directory[personId] ?? {
                  id: personId,
                  isPlaceholder: false,
                  name: "Someone",
                }
            )}
            currency={expense.currency}
            item={item}
            key={item.id}
            meId={meId}
            members={members}
            onChange={(next) => void change(next)}
            pending={
              pending !== null && pending.itemId === item.id ? pending : null
            }
            readOnly={readOnly}
          />
        ))}
      </ul>
      {expense.extras_minor > 0 ? (
        <div className="flex items-center justify-between border-border border-t pt-2 text-sm">
          <span className="text-muted-foreground">Tax, tip &amp; fees</span>
          <Money
            amountMinor={expense.extras_minor}
            className="text-foreground"
            currency={expense.currency}
          />
        </div>
      ) : null}
      <p className="flex flex-wrap items-baseline gap-1.5 border-border border-t pt-2 text-sm">
        <span>Your share so far</span>
        <Money
          amountMinor={myShareMinor(expense, meId)}
          className="font-medium text-foreground"
          currency={expense.currency}
        />
        <span className="text-muted-foreground">incl. tax and tip</span>
      </p>
    </section>
  )
}

function ClaimLine({
  claimants,
  currency,
  item,
  meId,
  members,
  onChange,
  pending,
  readOnly,
}: {
  claimants: ClaimPerson[]
  currency: string
  item: Item
  meId: string
  members: ClaimPerson[]
  onChange: (change: {
    claim: boolean
    itemId: string
    personId: string
  }) => void
  pending: { claim: boolean; personId: string } | null
  readOnly: boolean
}) {
  const people = itemPeople(item)
  const mine = people.includes(meId)
  const busy = pending !== null

  return (
    <li className="flex min-h-6 items-center gap-2 text-sm">
      {readOnly ? null : (
        <Checkbox
          aria-label="I had this"
          checked={mine}
          disabled={busy}
          onCheckedChange={() =>
            onChange({ claim: !mine, itemId: item.id, personId: meId })
          }
        />
      )}
      <span className="min-w-0 flex-1 truncate">{item.name}</span>
      <Money
        amountMinor={item.amount_minor}
        className="shrink-0 text-foreground"
        currency={currency}
      />
      <span className="flex w-24 shrink-0 justify-end">
        {claimants.length === 0 ? (
          <span className="text-muted-foreground text-xs">Unclaimed</span>
        ) : (
          <AvatarStack people={claimants} size="sm" />
        )}
      </span>
      {readOnly ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                aria-label={`Claim options for ${item.name}`}
                disabled={busy}
                size="icon-xs"
                type="button"
                variant="ghost"
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="normal-case tracking-normal">
                Claim for…
              </DropdownMenuLabel>
              {members.map((member) => (
                <DropdownMenuCheckboxItem
                  checked={people.includes(member.id)}
                  disabled={busy}
                  key={member.id}
                  onCheckedChange={() =>
                    onChange({
                      claim: !people.includes(member.id),
                      itemId: item.id,
                      personId: member.id,
                    })
                  }
                >
                  {displayName(
                    { id: member.id, name: member.name },
                    meId,
                    "Someone"
                  )}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}
