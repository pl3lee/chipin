import {
  compactBalance,
  compactSectionTitle,
} from "@chipin/core/compact-balance"
import {
  type ConvertedAmount,
  toConvertedAmount,
} from "@chipin/core/conversion"
import { ADD_FRIEND_PARAM, addFriendRequested } from "@chipin/core/first-run"
import { friendSections } from "@chipin/core/friend"
import type { Person } from "@chipin/core/generated/model"
import { personAccessibleName } from "@chipin/core/person"
import { Mail, RefreshCw, UserPlus, UsersRound } from "lucide-react"
import { useState } from "react"
import { Link, useSearchParams } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { PersonAvatar } from "~/components/person-avatar"
import { PersonName } from "~/components/person-name"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { AddFriendDialog } from "~/features/people/add-friend-dialog"
import {
  CompactBalance,
  CompactRatesNote,
  compactRatesSummary,
} from "~/features/people/compact-balance"
import { useGetV1Balances, useGetV1Friends } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

type FriendRowProps = {
  balances: readonly { amountMinor: number; currency: string }[]
  converted: ConvertedAmount | null
  friend: Person
  sharedRatesDate: string | null
  showEmail: boolean
}

function FriendRow({
  balances,
  converted,
  friend,
  sharedRatesDate,
  showEmail,
}: FriendRowProps) {
  const [emailOpen, setEmailOpen] = useState(false)
  const email = friend.email?.trim() ? friend.email : null
  const revealable = email !== null && !showEmail
  const emailId = `friend-email-${friend.id}`

  return (
    <li>
      <div className="flex items-start gap-1 px-4 py-3">
        <Link
          className="flex min-w-0 flex-1 items-start gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          to={`/app/friends/${friend.id}`}
        >
          <PersonAvatar
            id={friend.id}
            isPlaceholder={friend.is_placeholder}
            name={friend.name}
          />
          <CompactBalance
            balances={balances}
            className="min-w-0 flex-1"
            converted={converted}
            sharedRatesDate={sharedRatesDate}
            showSingleLabel={false}
            title={
              <span className="block min-w-0">
                <span className="block font-medium text-sm [overflow-wrap:anywhere]">
                  <PersonName person={friend} />
                </span>
                {showEmail && email ? (
                  <span className="block text-muted-foreground text-xs [overflow-wrap:anywhere]">
                    {email}
                  </span>
                ) : null}
              </span>
            }
          />
        </Link>
        {revealable ? (
          <button
            aria-controls={emailId}
            aria-expanded={emailOpen}
            aria-label={`${emailOpen ? "Hide" : "Show"} email for ${personAccessibleName(friend)}`}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            onClick={() => setEmailOpen((value) => !value)}
            type="button"
          >
            <Mail aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>
      {revealable ? (
        <p
          className="pr-4 pb-3 pl-[60px] text-muted-foreground text-sm [overflow-wrap:anywhere]"
          hidden={!emailOpen}
          id={emailId}
        >
          {email}
        </p>
      ) : null}
    </li>
  )
}

export function FriendsPage() {
  const friendsQuery = useGetV1Friends()
  const balancesQuery = useGetV1Balances()
  const [addFriendOpen, setAddFriendOpen] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const friendFormRequested = addFriendRequested(
    searchParams.get(ADD_FRIEND_PARAM)
  )
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const balances = successData(balancesQuery.data?.data)?.friends ?? []
  const sections = friendSections(friends, balances)
  const sectionRows = sections.map((group) => ({
    ...group,
    rows: group.rows.map(({ balanceLine, friend }) => {
      const converted = toConvertedAmount(balanceLine?.converted)
      const amounts = (balanceLine?.balances ?? []).map((balance) => ({
        amountMinor: balance.amount_minor,
        currency: balance.currency,
      }))
      return {
        balance: compactBalance(amounts, converted),
        balances: amounts,
        converted,
        friend,
      }
    }),
  }))
  const rates = compactRatesSummary(
    sectionRows.flatMap((group) =>
      group.rows.map(({ balance }) => balance.estimate)
    )
  )
  const sharedRatesDate = rates?.date ?? null
  const nameCounts = new Map<string, number>()
  for (const friend of friends) {
    const key = friend.name.trim().toLowerCase()
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1)
  }
  const loading = friendsQuery.isPending || balancesQuery.isPending
  const loadError = friendsQuery.error ?? balancesQuery.error

  return (
    <div className="py-5 lg:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
          Friends
        </h1>
        {friends.length > 0 ? (
          <Button onClick={() => setAddFriendOpen(true)}>
            <UserPlus />
            Add friend
          </Button>
        ) : null}
      </header>

      {loading ? (
        <div className="mt-6 space-y-3">
          {[0, 1, 2].map((row) => (
            <div className="flex items-center gap-3" key={row}>
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="mt-6">
          <EmptyState
            action={
              <Button
                onClick={() => {
                  void friendsQuery.refetch()
                  void balancesQuery.refetch()
                }}
                variant="outline"
              >
                <RefreshCw />
                Try again
              </Button>
            }
            description="We could not load your friends. Check the connection and try again."
            icon={UsersRound}
            title="Friends did not load."
          />
        </div>
      ) : friends.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            action={
              <Button onClick={() => setAddFriendOpen(true)}>
                <UserPlus />
                Add your first friend
              </Button>
            }
            description="Add the people you split rent, trips and dinners with. They do not need an account yet."
            icon={UsersRound}
            title="No friends yet."
          />
        </div>
      ) : (
        <>
          {rates ? <CompactRatesNote className="mt-4" summary={rates} /> : null}
          <div className="mt-4 space-y-6">
            {sectionRows.map((group) => (
              <section key={group.direction}>
                <h2 className="mb-2 font-medium text-muted-foreground text-sm">
                  {compactSectionTitle(group.direction)}
                </h2>
                <ul className="divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
                  {group.rows.map(({ balances, converted, friend }) => (
                    <FriendRow
                      balances={balances}
                      converted={converted}
                      friend={friend}
                      key={friend.id}
                      sharedRatesDate={sharedRatesDate}
                      showEmail={
                        Boolean(friend.email?.trim()) &&
                        (nameCounts.get(friend.name.trim().toLowerCase()) ??
                          0) > 1
                      }
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      <AddFriendDialog
        onOpenChange={(open) => {
          setAddFriendOpen(open)
          if (!open && friendFormRequested) {
            const next = new URLSearchParams(searchParams)
            next.delete(ADD_FRIEND_PARAM)
            setSearchParams(next, { preventScrollReset: true, replace: true })
          }
        }}
        open={addFriendOpen || friendFormRequested}
      />
    </div>
  )
}
