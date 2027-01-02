import type { Expense, Item, Person } from "@chipin/core/generated/model"
import {
  CLAIM_HINT,
  CLAIMS_DECLINED_NOTE,
  claimPrompt,
  EXTRAS_SPLIT_NOTE,
  type ItemClaimChange,
} from "@chipin/core/item-claims"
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
  const queryClient = useQueryClient()
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const { change, pendingItemIds, saved } = useItemClaim(expense.id, meId)
  const declineButtonRef = useRef<HTMLButtonElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const declineInFlight = useRef(false)
  const keptButtonFocus = useRef(false)
  const focusHeading = useRef(false)
  const decline = usePostV1ExpensesByExpenseIdItemClaimsConfirm({
    mutation: {
      onSuccess: async () => {
        await queryClient.invalidateQueries()
        const button = declineButtonRef.current
        focusHeading.current =
          keptButtonFocus.current &&
          button !== null &&
          button.ownerDocument.activeElement === button
      },
      onSettled: () => {
        declineInFlight.current = false
      },
    },
  })
  const declineDisabled = pendingItemIds.length > 0 || decline.isPending

  useLayoutEffect(() => {
    if (!decline.isSuccess || !focusHeading.current) return
    focusHeading.current = false

    const heading = headingRef.current
    const document = heading?.ownerDocument
    if (
      heading?.isConnected &&
      document?.hasFocus() &&
      document.activeElement === document.body &&
      !heading.closest('[data-slot="sheet-content"][data-closed]')
    ) {
      heading.focus({ preventScroll: true })
    }
  }, [decline.isSuccess])

  const declineRest = () => {
    if (declineDisabled || declineInFlight.current) return
    const button = declineButtonRef.current
    keptButtonFocus.current =
      button !== null && button.ownerDocument.activeElement === button
    declineInFlight.current = true
    decline.mutate({ expenseId: expense.id })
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
  const prompt = readOnly ? null : claimPrompt(expense, meId)

  return (
    <section className="space-y-2">
      <h3
        className="rounded-sm font-medium text-sm focus-visible:ring-2 focus-visible:ring-ring"
        ref={headingRef}
        tabIndex={-1}
      >
        Items
      </h3>
      {readOnly ? null : (
        <p className="text-muted-foreground text-xs">{CLAIM_HINT}</p>
      )}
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
            onChange={(next) => {
              decline.reset()
              void change(next)
            }}
            busy={decline.isPending || pendingItemIds.includes(item.id)}
            readOnly={readOnly}
          />
        ))}
      </ul>
      {summary ? (
        <p className="text-muted-foreground text-xs">{summary}</p>
      ) : null}
      {prompt === "declined" ? (
        <p className="text-muted-foreground text-xs">{CLAIMS_DECLINED_NOTE}</p>
      ) : prompt ? (
        <div className="space-y-1">
          <Button
            aria-describedby={
              decline.isError ? "item-claim-decline-error" : undefined
            }
            className="min-h-11"
            disabled={declineDisabled}
            focusableWhenDisabled
            onBlur={() => {
              keptButtonFocus.current = false
            }}
            onClick={declineRest}
            ref={declineButtonRef}
            size="sm"
            variant="ghost"
          >
            {prompt.action}
          </Button>
          {decline.isError ? (
            <p
              className="text-destructive text-xs"
              id="item-claim-decline-error"
              role="alert"
            >
              {errorMessage(decline.error)}
            </p>
          ) : null}
        </div>
      ) : null}
      {expense.extras_minor > 0 ? (
        <div className="border-border border-t pt-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Tax, tip &amp; fees</span>
            <Money
              amountMinor={expense.extras_minor}
              className="text-foreground"
              currency={expense.currency}
            />
          </div>
          <p className="text-muted-foreground text-xs">{EXTRAS_SPLIT_NOTE}</p>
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
        <span className="ml-auto text-muted-foreground text-xs" role="status">
          {saved || decline.isSuccess ? "Saved" : ""}
        </span>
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
