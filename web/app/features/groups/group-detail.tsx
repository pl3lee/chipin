import { INVITE_COPY_FAILED } from "@chipin/core/group-invite"
import { Search, X } from "lucide-react"
import { useMemo, useState } from "react"
import { useSearchParams } from "react-router"
import { toast } from "sonner"
import { ExpenseList, type ListExpensesParams } from "~/components/expense-list"
import { SectionError } from "~/components/section-error"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group"
import { Skeleton } from "~/components/ui/skeleton"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import { useSettleUp } from "~/features/settle-up/settle-up-context"
import { useDebouncedValue } from "~/hooks/use-debounced-value"
import { debtInvolving, toDebtLines } from "./group-balance"
import { GroupHeader } from "./group-header"
import { GroupInviteCard } from "./group-invite-card"
import { copyToClipboard, shareGroupInvite } from "./group-links"
import {
  GroupPageFailed,
  GroupPageSkeleton,
  GroupPageUnavailable,
  useGroupPage,
} from "./group-page"
import { GroupPosition } from "./group-position"
import { useGroupArchive } from "./use-group-archive"
import { useGroupInviteUrl } from "./use-invite-url"

export function GroupDetail() {
  const {
    balances,
    group,
    groupFailed,
    groupId,
    groupRetrying,
    isLoading,
    me,
    retryGroup,
    unavailable,
  } = useGroupPage()
  const [searchParams, setSearchParams] = useSearchParams()
  const expenseEditor = useExpenseEditor()
  const settleUp = useSettleUp()
  const { isPending: isArchiving, setArchived } = useGroupArchive(
    groupId,
    group?.name ?? ""
  )
  const inviteUrl = useGroupInviteUrl(group?.invite_url ?? "")
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search.trim(), 250)

  const filters = useMemo<ListExpensesParams>(
    () => ({
      group_id: groupId,
      prioritize_item_claims: true,
      ...(debouncedSearch ? { q: debouncedSearch } : {}),
    }),
    [debouncedSearch, groupId]
  )

  const dismissInvite = () => {
    setSearchParams(
      (prev) => {
        prev.delete("invite")
        return prev
      },
      { replace: true }
    )
  }

  const copyInvite = async () => {
    try {
      await copyToClipboard(inviteUrl)
      dismissInvite()
      toast.success("Invite link copied.")
    } catch {
      toast.error(INVITE_COPY_FAILED)
    }
  }

  const shareInvite = async (name: string) => {
    try {
      const result = await shareGroupInvite(name, inviteUrl)
      if (result === "cancelled") {
        return
      }
      dismissInvite()
      if (result === "copied") {
        toast.success("Invite link copied.")
      }
    } catch {
      toast.error("Could not share the invite link.", {
        action: { label: "Copy link", onClick: () => void copyInvite() },
      })
    }
  }

  if (unavailable) {
    return <GroupPageUnavailable />
  }

  if (isLoading) {
    return <GroupPageSkeleton />
  }

  if (!group && groupFailed) {
    return <GroupPageFailed onRetry={retryGroup} retrying={groupRetrying} />
  }

  if (!group) {
    return <GroupPageUnavailable />
  }

  const debts =
    balances.state === "ready" ? toDebtLines(balances.data.debts) : []
  const hasMyDebt = debtInvolving(debts, me.id).length > 0

  return (
    <div className="py-5 lg:py-8">
      <GroupHeader
        group={group}
        isArchiving={isArchiving}
        onAddExpense={() => expenseEditor.open({ groupId })}
        onArchive={() => {
          void setArchived(true)
        }}
        onCopyInvite={() => {
          void copyInvite()
        }}
        onSettleUp={() => settleUp.open({ groupId })}
        onUnarchive={() => {
          void setArchived(false)
        }}
        showSettleUp={hasMyDebt}
      />

      {searchParams.get("invite") === "1" ? (
        <div className="mt-5">
          <GroupInviteCard
            onShare={() => void shareInvite(group.name)}
            placeholderNames={(group.members ?? [])
              .filter((member) => member.is_placeholder)
              .map((member) => member.name)}
          />
        </div>
      ) : null}

      {balances.state === "loading" ? (
        <Skeleton className="mt-4 h-6 w-64" />
      ) : balances.state === "failed" ? (
        <SectionError
          onRetry={balances.retry}
          retrying={balances.retrying}
          section="balances"
        />
      ) : (
        <GroupPosition debts={debts} groupId={groupId} meId={me.id} />
      )}

      <div className="mt-6">
        <InputGroup className="w-full">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search this group's expenses"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search expenses"
            value={search}
          />
          {search.length > 0 ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-label="Clear search"
                onClick={() => setSearch("")}
                size="icon-xs"
                variant="ghost"
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
      </div>

      <div className="mt-3">
        <ExpenseList canAdd={false} filters={filters} />
      </div>
    </div>
  )
}
