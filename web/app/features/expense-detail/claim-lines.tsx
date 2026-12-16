import type { Expense, Item, Person } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { MoreHorizontal, UsersRound } from "lucide-react"
import { toast } from "sonner"
import { AvatarStack } from "~/components/avatar-stack"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { Checkbox } from "~/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import {
  itemPeople,
  myShareMinor,
  unclaimedSummary,
} from "~/features/expenses/item-claims"
import { errorMessage } from "~/features/shell/error-message"
import {
  useGetV1Groups,
  usePostV1ExpensesByExpenseIdItemClaimsConfirm,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import { type ItemClaimChange, useItemClaim } from "./use-item-claim"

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
  const queryClient = useQueryClient()
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const { change, pending } = useItemClaim(expense.id)
  const confirm = usePostV1ExpensesByExpenseIdItemClaimsConfirm({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries(),
      onError: (error) => toast.error(errorMessage(error)),
    },
  })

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
  const iClaimed = items.some((item) => itemPeople(item).includes(meId))

  return (
    <section className="space-y-2">
      <h3 className="font-medium text-sm">Items</h3>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <ClaimLine
            canSplitAmongEveryone={(group?.members ?? []).some(
              (member) =>
                !member.is_deleted && !itemPeople(item).includes(member.id)
            )}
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
            busy={pending !== null}
            readOnly={readOnly || confirm.isPending}
          />
        ))}
      </ul>
      {summary ? (
        <p className="text-muted-foreground text-xs">{summary}</p>
      ) : null}
      {expense.let_people_claim_items && !readOnly ? (
        expense.needs_item_claim_confirmation ? (
          <Button
            className="min-h-11 sm:h-8"
            disabled={pending !== null || confirm.isPending}
            onClick={() => confirm.mutate({ expenseId: expense.id })}
            size="sm"
            variant={iClaimed ? "default" : "outline"}
          >
            Done claiming
          </Button>
        ) : (
          <p className="text-muted-foreground text-xs">Claims confirmed</p>
        )
      ) : null}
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
  busy,
  canSplitAmongEveryone,
  claimants,
  currency,
  item,
  meId,
  members,
  onChange,
  readOnly,
}: {
  busy: boolean
  canSplitAmongEveryone: boolean
  claimants: ClaimPerson[]
  currency: string
  item: Item
  meId: string
  members: ClaimPerson[]
  onChange: (change: ItemClaimChange) => void
  readOnly: boolean
}) {
  const people = itemPeople(item)
  const mine = people.includes(meId)

  return (
    <li className="flex min-h-11 items-center gap-2 text-sm sm:min-h-6">
      {readOnly ? null : (
        <Checkbox
          aria-label="I had this"
          checked={mine}
          className="size-5"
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
                className="size-11 sm:size-7"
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
              <DropdownMenuItem
                disabled={!canSplitAmongEveryone || busy}
                onClick={() => onChange({ itemId: item.id, everyone: true })}
              >
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"
                >
                  <UsersRound className="size-3.5" />
                </span>
                Everyone
              </DropdownMenuItem>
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
                  <span aria-hidden="true" className="flex shrink-0">
                    <PersonAvatar
                      id={member.id}
                      isPlaceholder={member.isPlaceholder}
                      name={member.name}
                      size="sm"
                    />
                  </span>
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
