import type { ConvertedAmount } from "@chipin/core/conversion"
import {
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
} from "@chipin/core/friend"
import { RefreshCw, UsersRound } from "lucide-react"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { ApproxAmount } from "~/features/conversion/approx-amount"
import type { ShellMe } from "~/features/shell/shell-data"
import { useGetV1Balances, useGetV1Groups } from "~/generated/api/client"
import { pluralize } from "~/lib/plural"

import { CreateGroupDialog } from "./create-group-dialog"
import {
  type CurrencyTotal,
  myGroupConverted,
  myGroupNet,
} from "./group-balance"
import { GroupKindIcon } from "./group-kind-icon"

export type GroupsIndexProps = {
  createOnLoad?: boolean
  me: ShellMe
}

function GroupBalance({
  converted,
  totals,
}: {
  converted: ConvertedAmount | null
  totals: CurrencyTotal[]
}) {
  if (totals.length === 0) {
    return <span className="text-muted-foreground text-sm">Settled up</span>
  }

  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-sm max-[430px]:basis-full max-[430px]:pl-12 min-[431px]:shrink-0 min-[431px]:items-end">
      {totals.map((total) => (
        <span key={total.currency}>
          <span className="text-muted-foreground">
            {total.amountMinor > 0
              ? `${BALANCE_STATUS_YOU_ARE_OWED} `
              : `${BALANCE_STATUS_YOU_OWE} `}
          </span>
          <Money
            amountMinor={Math.abs(total.amountMinor)}
            className="font-medium"
            currency={total.currency}
            tone={total.amountMinor > 0 ? "owed" : "owe"}
          />
        </span>
      ))}
      <ApproxAmount
        converted={converted}
        direction={
          converted && converted.amountMinor !== 0
            ? converted.amountMinor > 0
              ? "owed"
              : "owe"
            : null
        }
      />
    </span>
  )
}

function GroupRow({
  converted,
  group,
  totals,
}: {
  converted: ConvertedAmount | null
  group: {
    archived_at: string | null
    id: string
    kind: string
    members: { id: string; is_placeholder: boolean; name: string }[] | null
    name: string
  }
  totals: CurrencyTotal[]
}) {
  const members = group.members ?? []

  return (
    <Link
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      to={`/app/groups/${group.id}`}
    >
      <GroupKindIcon kind={group.kind} />
      <span className="min-w-0 flex-1 basis-40">
        <span className="block font-medium text-sm [overflow-wrap:anywhere]">
          {group.name}
        </span>
        <span className="block whitespace-nowrap text-muted-foreground text-xs">
          {pluralize(members.length, "person", "people")}
        </span>
        {group.archived_at ? (
          <span className="block text-muted-foreground text-xs">Archived</span>
        ) : null}
      </span>
      <GroupBalance converted={converted} totals={totals} />
    </Link>
  )
}

function GroupsSkeleton() {
  return (
    <div className="divide-y divide-border">
      {["one", "two", "three", "four", "five"].map((key) => (
        <div className="flex items-center gap-3 px-4 py-3" key={key}>
          <Skeleton className="size-9 rounded-[9px]" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="ml-auto h-4 w-24" />
        </div>
      ))}
    </div>
  )
}

export function GroupsIndex({ createOnLoad = false, me }: GroupsIndexProps) {
  const navigate = useNavigate()
  const [createOpen, setCreateOpen] = useState(createOnLoad)
  const [showArchived, setShowArchived] = useState(false)
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const balancesQuery = useGetV1Balances()

  const groups =
    groupsQuery.data?.status === 200 ? (groupsQuery.data.data.groups ?? []) : []
  const balances =
    balancesQuery.data?.status === 200 ? balancesQuery.data.data.groups : null

  const active = groups.filter((group) => !group.archived_at)
  const archived = groups.filter((group) => group.archived_at)

  const handleCreateOpenChange = (open: boolean) => {
    setCreateOpen(open)
    if (!open && createOnLoad) {
      navigate("/app/groups", { replace: true })
    }
  }

  const totalsFor = (groupId: string) => myGroupNet(balances, groupId)
  const convertedFor = (groupId: string) => myGroupConverted(balances, groupId)

  return (
    <div className="py-5 lg:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
          Groups
        </h1>
        {active.length > 0 || archived.length > 0 || groupsQuery.isError ? (
          <Button onClick={() => setCreateOpen(true)}>
            <UsersRound />
            New group
          </Button>
        ) : null}
      </header>

      <div className="mt-5">
        {groupsQuery.isLoading ? (
          <GroupsSkeleton />
        ) : groupsQuery.isError ? (
          <EmptyState
            action={
              <Button
                onClick={() => {
                  void groupsQuery.refetch()
                }}
                variant="outline"
              >
                <RefreshCw />
                Try again
              </Button>
            }
            description="We could not load your groups. Check the connection and try again."
            icon={UsersRound}
            title="Groups did not load."
          />
        ) : active.length === 0 ? (
          <EmptyState
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <UsersRound />
                Create your first group
              </Button>
            }
            description="Start with a home, a trip, or the people you split bills with."
            icon={UsersRound}
            title="No groups yet."
          />
        ) : (
          <div className="divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
            {active.map((group) => (
              <GroupRow
                converted={convertedFor(group.id)}
                group={group}
                key={group.id}
                totals={totalsFor(group.id)}
              />
            ))}
          </div>
        )}

        {archived.length > 0 ? (
          <div className="mt-5">
            <button
              aria-expanded={showArchived}
              className="inline-flex min-h-11 min-w-11 items-center text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => setShowArchived((shown) => !shown)}
              type="button"
            >
              {showArchived ? "Hide archived" : "Show archived"}
            </button>
            {showArchived ? (
              <div className="mt-2 divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
                {archived.map((group) => (
                  <GroupRow
                    converted={convertedFor(group.id)}
                    group={group}
                    key={group.id}
                    totals={totalsFor(group.id)}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <CreateGroupDialog
        defaultCurrency={me.defaultCurrency}
        onOpenChange={handleCreateOpenChange}
        open={createOpen}
      />
    </div>
  )
}
