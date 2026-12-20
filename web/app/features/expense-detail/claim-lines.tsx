import type { Expense, Item, Person } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDown, UsersRound } from "lucide-react"
import { useLayoutEffect, useRef } from "react"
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
import { cn } from "~/lib/utils"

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
  const confirmButtonRef = useRef<HTMLButtonElement>(null)
  const confirmedRef = useRef<HTMLParagraphElement>(null)
  const confirmationInFlight = useRef(false)
  const keptButtonFocus = useRef(false)
  const focusConfirmation = useRef(false)
  const confirm = usePostV1ExpensesByExpenseIdItemClaimsConfirm({
    mutation: {
      onSuccess: async () => {
        await queryClient.invalidateQueries()
        const button = confirmButtonRef.current
        focusConfirmation.current =
          keptButtonFocus.current &&
          button !== null &&
          button.ownerDocument.activeElement === button
      },
      onSettled: () => {
        confirmationInFlight.current = false
      },
    },
  })
  const confirmationDisabled = pending !== null || confirm.isPending

  useLayoutEffect(() => {
    if (!confirm.isSuccess || !focusConfirmation.current) return
    focusConfirmation.current = false

    const status = confirmedRef.current
    const document = status?.ownerDocument
    if (
      status?.isConnected &&
      document?.hasFocus() &&
      document.activeElement === document.body &&
      !status.closest('[data-slot="sheet-content"][data-closed]')
    ) {
      status.focus({ preventScroll: true })
    }
  }, [confirm.isSuccess])

  const confirmClaims = () => {
    if (confirmationDisabled || confirmationInFlight.current) return
    const button = confirmButtonRef.current
    keptButtonFocus.current =
      button !== null && button.ownerDocument.activeElement === button
    confirmationInFlight.current = true
    confirm.mutate({ expenseId: expense.id })
  }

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
            busy={pending !== null || confirm.isPending}
            readOnly={readOnly}
          />
        ))}
      </ul>
      {summary ? (
        <p className="text-muted-foreground text-xs">{summary}</p>
      ) : null}
      {expense.let_people_claim_items && !readOnly ? (
        expense.needs_item_claim_confirmation || confirm.isPending ? (
          <div className="space-y-1">
            <p
              className="text-muted-foreground text-xs"
              id="item-claim-confirmation-help"
            >
              Item choices save as you make them. Done claiming confirms only
              your choices and removes the expense from your items to confirm.
            </p>
            <Button
              aria-describedby={
                confirm.isError
                  ? "item-claim-confirmation-help item-claim-confirmation-error"
                  : "item-claim-confirmation-help"
              }
              className="relative min-h-11"
              disabled={confirmationDisabled}
              focusableWhenDisabled
              onBlur={() => {
                keptButtonFocus.current = false
              }}
              onClick={confirmClaims}
              ref={confirmButtonRef}
              size="sm"
              variant={iClaimed ? "default" : "outline"}
            >
              <span
                aria-hidden={confirm.isPending}
                className={cn(confirm.isPending && "invisible")}
              >
                Done claiming
              </span>
              {confirm.isPending ? (
                <span className="absolute inset-0 grid place-items-center">
                  Confirming…
                </span>
              ) : null}
            </Button>
            {confirm.isError ? (
              <p
                className="text-destructive text-xs"
                id="item-claim-confirmation-error"
                role="alert"
              >
                {errorMessage(confirm.error)}
              </p>
            ) : null}
          </div>
        ) : (
          <p
            className="rounded-sm text-muted-foreground text-xs focus-visible:ring-2 focus-visible:ring-ring"
            ref={confirmedRef}
            tabIndex={-1}
          >
            Claims confirmed
          </p>
        )
      ) : null}
      <p className="sr-only" role="status">
        {confirm.isPending ? "Confirming…" : ""}
      </p>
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
    <li
      className={cn(
        "items-center gap-x-2 text-sm",
        readOnly
          ? "flex min-h-11 sm:min-h-6"
          : "grid grid-cols-[auto_minmax(0,1fr)_auto]"
      )}
    >
      {readOnly ? null : (
        <Checkbox
          aria-label={`I had this · ${item.name}`}
          checked={mine}
          className="row-span-2 size-11 self-start border-transparent bg-transparent before:absolute before:size-5 before:rounded-sm before:border before:border-input before:bg-card data-checked:border-transparent data-checked:bg-transparent data-checked:before:border-primary data-checked:before:bg-primary [&_[data-slot=checkbox-indicator]]:relative"
          disabled={busy}
          onCheckedChange={() =>
            onChange({ claim: !mine, itemId: item.id, personId: meId })
          }
        />
      )}
      <span
        className={cn("col-start-2 min-w-0 break-words", readOnly && "flex-1")}
      >
        {item.name}
      </span>
      <Money
        amountMinor={item.amount_minor}
        className="shrink-0 text-foreground"
        currency={currency}
      />
      <span
        className={cn(
          "col-start-2 flex min-w-0 flex-wrap",
          readOnly && "w-24 shrink-0 justify-end"
        )}
      >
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
                aria-label={`Claim for… · ${item.name}`}
                className="min-h-11 justify-self-end"
                disabled={busy}
                size="xs"
                type="button"
                variant="ghost"
              />
            }
          >
            Claim for…
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="normal-case tracking-normal">
                Claim for…
              </DropdownMenuLabel>
              <DropdownMenuItem
                className="max-sm:min-h-11"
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
                  className="max-sm:min-h-11"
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
