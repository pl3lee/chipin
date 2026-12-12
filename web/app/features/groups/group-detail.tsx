import { absoluteGroupInviteUrl } from "@chipin/core/group-invite"
import { Search, X } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

import { ExpenseList, type ListExpensesParams } from "~/components/expense-list"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import { useSettleUp } from "~/features/settle-up/settle-up-context"
import { useDebouncedValue } from "~/hooks/use-debounced-value"
import { toDebtLines } from "./group-balance"
import { GroupHeader } from "./group-header"
import { copyToClipboard } from "./group-links"
import {
  GroupPageSkeleton,
  GroupPageUnavailable,
  useGroupPage,
} from "./group-page"
import { GroupPosition } from "./group-position"
import { useGroupArchive } from "./use-group-archive"

export function GroupDetail() {
  const { balances, group, groupId, isLoading, me } = useGroupPage()
  const expenseEditor = useExpenseEditor()
  const settleUp = useSettleUp()
  const { isPending: isArchiving, setArchived } = useGroupArchive(groupId)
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

  const copyInvite = async () => {
    if (!group) {
      return
    }

    try {
      await copyToClipboard(
        absoluteGroupInviteUrl(group.invite_url, window.location.origin)
      )
      toast.success("Invite link copied.")
    } catch {
      toast.error("Could not copy the link. Open Settings to copy it.")
    }
  }

  if (isLoading) {
    return <GroupPageSkeleton />
  }

  if (!group) {
    return <GroupPageUnavailable />
  }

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
      />

      <GroupPosition
        debts={toDebtLines(balances?.debts)}
        groupId={groupId}
        meId={me.id}
      />

      <div className="mt-6 flex justify-end">
        <InputGroup className="w-full sm:max-w-xs">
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
        <ExpenseList filters={filters} />
      </div>
    </div>
  )
}
