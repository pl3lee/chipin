import type {
  GroupBalancesResponseBody,
  GroupBody,
} from "@chipin/core/generated/model"
import type { SectionState } from "@chipin/core/section-error"
import { sectionState } from "@chipin/core/section-error"
import { ArrowLeft } from "lucide-react"
import { Link, useOutletContext } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import type { ShellMe } from "~/features/shell/shell-data"
import {
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
} from "~/generated/api/client"
import type { AppShellContext } from "~/routes/app-layout"

export type GroupPageContext = AppShellContext & {
  groupId: string
}

export type BalancesSection = SectionState<GroupBalancesResponseBody>

export type GroupPageData = {
  balances: BalancesSection
  group: GroupBody | null
  groupId: string
  isLoading: boolean
  me: ShellMe
}

export const useGroupPage = (): GroupPageData => {
  const { groupId, shell } = useOutletContext<GroupPageContext>()
  const groupQuery = useGetV1GroupsByGroupId(groupId)
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId)

  const balancesData =
    balancesQuery.data?.status === 200 ? balancesQuery.data.data : null

  return {
    balances: sectionState({
      data: balancesData,
      error: balancesQuery.error,
      isPending: balancesQuery.isPending,
      retry: () => void balancesQuery.refetch(),
      retrying: balancesQuery.isFetching,
    }),
    group: groupQuery.data?.status === 200 ? groupQuery.data.data : null,
    groupId,
    isLoading: groupQuery.isLoading,
    me: shell.me,
  }
}

export function GroupPageSkeleton() {
  return (
    <div className="py-5 lg:py-8">
      <div className="flex items-start gap-4">
        <Skeleton className="size-11 rounded-[11px]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-5 w-32" />
        </div>
      </div>
      <Skeleton className="mt-5 h-4 w-48" />
      <Skeleton className="mt-6 ml-auto h-9 w-full max-w-xs" />
      <div className="mt-4 space-y-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  )
}

export function GroupPageUnavailable() {
  return (
    <div className="py-8">
      <EmptyState
        action={
          <Button
            nativeButton={false}
            render={<Link to="/app/groups" />}
            variant="outline"
          >
            Back to groups
          </Button>
        }
        description="It may have been deleted, or you are not a member any more."
        title="This group is not available"
      />
    </div>
  )
}

export function GroupSubPageHeader({
  group,
  title,
}: {
  group: GroupBody
  title: string
}) {
  return (
    <header>
      <Link
        className="inline-flex items-center gap-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground"
        to={`/app/groups/${group.id}`}
      >
        <ArrowLeft className="size-4" />
        {group.name}
      </Link>
      <h1 className="mt-2 font-heading font-semibold text-2xl tracking-tight">
        {title}
      </h1>
    </header>
  )
}
