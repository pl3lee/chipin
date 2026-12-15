import { toConvertedAmount } from "@chipin/core/conversion"
import { ADD_FRIEND_PARAM, addFriendRequested } from "@chipin/core/first-run"
import { friendSections, outstandingBalances } from "@chipin/core/friend"
import { RefreshCw, UserPlus, UsersRound } from "lucide-react"
import { useState } from "react"
import { Link, useSearchParams } from "react-router"
import { BalanceLabel } from "~/components/balance-label"
import { EmptyState } from "~/components/empty-state"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { ApproxAmount } from "~/features/conversion/approx-amount"
import { AddFriendDialog } from "~/features/people/add-friend-dialog"
import { useGetV1Balances, useGetV1Friends } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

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
  const balancesByPerson = new Map(
    balances.map((line) => [line.person.id, line])
  )
  const sections = friendSections(friends, balances)
  const loading = friendsQuery.isPending || balancesQuery.isPending
  const loadError = friendsQuery.error ?? balancesQuery.error

  return (
    <div className="py-5 lg:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
          Friends
        </h1>
        <Button onClick={() => setAddFriendOpen(true)}>
          <UserPlus />
          Add friend
        </Button>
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
            title="Friends did not load"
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
            title="No friends yet"
          />
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {sections.map((group) => (
            <section key={group.title}>
              <h2 className="mb-2 font-medium text-muted-foreground text-sm">
                {group.title}
              </h2>
              <ul className="border-border border-t">
                {group.friends.map((friend) => {
                  const line = balancesByPerson.get(friend.id)
                  const active = outstandingBalances(line?.balances)

                  return (
                    <li className="border-border/70 border-b" key={friend.id}>
                      <Link
                        className="flex items-center gap-3 py-3 transition-colors hover:bg-muted/40"
                        to={`/app/friends/${friend.id}`}
                      >
                        <PersonAvatar
                          id={friend.id}
                          isPlaceholder={friend.is_placeholder}
                          name={friend.name}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-sm">
                            {friend.name}
                          </span>
                          <span className="block truncate text-muted-foreground text-xs">
                            {friend.email ?? "Not signed up yet"}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                          {active.length === 0 ? (
                            <span className="text-muted-foreground text-sm">
                              Settled up
                            </span>
                          ) : (
                            active.map((balance) => (
                              <BalanceLabel
                                amountMinor={balance.amount_minor}
                                currency={balance.currency}
                                key={balance.currency}
                              />
                            ))
                          )}
                          <ApproxAmount
                            converted={toConvertedAmount(line?.converted)}
                          />
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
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
