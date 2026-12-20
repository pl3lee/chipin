import { compactBalance } from "@chipin/core/compact-balance"
import type { ConvertedAmount } from "@chipin/core/conversion"
import { RefreshCw, UsersRound } from "lucide-react"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import {
  CompactBalance,
  CompactRatesNote,
  compactRatesSummary,
} from "~/features/people/compact-balance"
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

type GroupSummary = {
  archived_at: string | null
  id: string
  kind: string
  members: { id: string; is_placeholder: boolean; name: string }[] | null
  name: string
}

type GroupRowData = {
  balances: CurrencyTotal[]
  converted: ConvertedAmount | null
  group: GroupSummary
}

function GroupRow({
  balances,
  converted,
  group,
  sharedRatesDate,
}: GroupRowData & { sharedRatesDate: string | null }) {
  const members = group.members ?? []
  const balance = compactBalance(balances, converted)
  const originalCount = balance.owed.length + balance.owe.length
  const simple =
    balance.direction !== "mixed" &&
    originalCount <= 1 &&
    balance.estimate === null

  return (
    <Link
      className="block px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      to={`/app/groups/${group.id}`}
    >
      <CompactBalance
        balances={balances}
        converted={converted}
        sharedRatesDate={sharedRatesDate}
        showSingleLabel
        stacked={!simple}
        title={
          <span className="flex min-w-0 items-start gap-3">
            <GroupKindIcon kind={group.kind} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-sm [overflow-wrap:anywhere]">
                {group.name}
              </span>
              <span className="block text-muted-foreground text-xs">
                {pluralize(members.length, "person", "people")}
              </span>
              {group.archived_at ? (
                <span className="block text-muted-foreground text-xs">
                  Archived
                </span>
              ) : null}
            </span>
          </span>
        }
      />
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
  const rowsFor = (list: readonly GroupSummary[]): GroupRowData[] =>
    list.map((group) => ({
      balances: myGroupNet(balances, group.id),
      converted: myGroupConverted(balances, group.id),
      group,
    }))
  const activeRows = rowsFor(active)
  const archivedRows = rowsFor(archived)
  const displayedRows = showArchived
    ? [...activeRows, ...archivedRows]
    : activeRows
  const rates = compactRatesSummary(
    displayedRows.flatMap(
      ({ balances: totals, converted }) =>
        compactBalance(totals, converted).estimate
    )
  )
  const sharedRatesDate = rates?.date ?? null

  const handleCreateOpenChange = (open: boolean) => {
    setCreateOpen(open)
    if (!open && createOnLoad) {
      navigate("/app/groups", { replace: true })
    }
  }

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
        {rates ? <CompactRatesNote className="mb-4" summary={rates} /> : null}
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
          <ul className="divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
            {activeRows.map((row) => (
              <li key={row.group.id}>
                <GroupRow
                  balances={row.balances}
                  converted={row.converted}
                  group={row.group}
                  sharedRatesDate={sharedRatesDate}
                />
              </li>
            ))}
          </ul>
        )}

        {archived.length > 0 ? (
          <div className="mt-5">
            <button
              aria-expanded={showArchived}
              className="inline-flex min-h-11 min-w-11 items-center text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              onClick={() => setShowArchived((shown) => !shown)}
              type="button"
            >
              {showArchived ? "Hide archived" : "Show archived"}
            </button>
            {showArchived ? (
              <ul className="mt-2 divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
                {archivedRows.map((row) => (
                  <li key={row.group.id}>
                    <GroupRow
                      balances={row.balances}
                      converted={row.converted}
                      group={row.group}
                      sharedRatesDate={sharedRatesDate}
                    />
                  </li>
                ))}
              </ul>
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
