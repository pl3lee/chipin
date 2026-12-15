import type {
  GroupBalancesResponseBody,
  GroupBody,
} from "@chipin/core/generated/model"
import {
  GROUP_UNAVAILABLE_ACTION,
  GROUP_UNAVAILABLE_BODY,
  GROUP_UNAVAILABLE_TITLE,
} from "@chipin/core/group-unavailable"
import type { SectionState } from "@chipin/core/section-error"
import { sectionState } from "@chipin/core/section-error"
import { ArrowLeft } from "lucide-react"
import { Link, useOutletContext } from "react-router"
import { EmptyState } from "~/components/empty-state"
import { SectionError } from "~/components/section-error"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import type { ShellMe } from "~/features/shell/shell-data"
import {
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
} from "~/generated/api/client"
import { ApiError } from "~/lib/orval-fetch"
import type { AppShellContext } from "~/routes/app-layout"

export type GroupPageContext = AppShellContext & {
  groupId: string
}

export type BalancesSection = SectionState<GroupBalancesResponseBody>

export type GroupPageData = {
  balances: BalancesSection
  group: GroupBody | null
  groupFailed: boolean
  groupId: string
  groupRetrying: boolean
  isLoading: boolean
  me: ShellMe
  retryGroup: () => void
  unavailable: boolean
}

const isNotFound = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404

export const useGroupPage = (): GroupPageData => {
  const { groupId, shell } = useOutletContext<GroupPageContext>()
  const groupQuery = useGetV1GroupsByGroupId(groupId)
  const balancesQuery = useGetV1GroupsByGroupIdBalances(groupId)

  const balancesData =
    balancesQuery.data?.status === 200 ? balancesQuery.data.data : null

  return {
    balances: sectionState({
      data: balancesData,
      isPending: balancesQuery.isPending,
      retry: () => void balancesQuery.refetch(),
      retrying: balancesQuery.isFetching,
    }),
    group:
      groupQuery.data?.status === 200 && !isNotFound(groupQuery.error)
        ? groupQuery.data.data
        : null,
    groupFailed:
      groupQuery.isError &&
      groupQuery.data?.status !== 200 &&
      !isNotFound(groupQuery.error),
    groupId,
    groupRetrying: groupQuery.isFetching,
    isLoading: groupQuery.isLoading,
    me: shell.me,
    retryGroup: () => {
      void groupQuery.refetch()
    },
    unavailable: isNotFound(groupQuery.error),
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

export function GroupPageFailed({
  onRetry,
  retrying,
}: {
  onRetry: () => void
  retrying: boolean
}) {
  return (
    <div className="py-8">
      <SectionError onRetry={onRetry} retrying={retrying} section="group" />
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
            {GROUP_UNAVAILABLE_ACTION}
          </Button>
        }
        description={GROUP_UNAVAILABLE_BODY}
        title={GROUP_UNAVAILABLE_TITLE}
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
