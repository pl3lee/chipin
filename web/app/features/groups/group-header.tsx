import type { GroupBody } from "@chipin/core/generated/model"
import { groupKind } from "@chipin/core/group-kind"
import {
  Archive,
  Download,
  HandCoins,
  Link2,
  MoreHorizontal,
  Plus,
  Scale,
  Settings2,
  Undo2,
  Upload,
} from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { AvatarStack } from "~/components/avatar-stack"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { ReportDialog } from "~/features/people/report-dialog"
import { pluralize } from "~/lib/plural"
import { GroupKindIcon } from "./group-kind-icon"
import { groupExportCsvUrl, groupImportUrl } from "./group-links"

export type GroupHeaderProps = {
  group: GroupBody
  isArchiving: boolean
  onAddExpense: () => void
  onArchive: () => void
  onCopyInvite: () => void
  onSettleUp: () => void
  onUnarchive: () => void
  showSettleUp: boolean
}

export function GroupHeader({
  group,
  isArchiving,
  onAddExpense,
  onArchive,
  onCopyInvite,
  onSettleUp,
  onUnarchive,
  showSettleUp,
}: GroupHeaderProps) {
  const [reportOpen, setReportOpen] = useState(false)
  const members = group.members ?? []
  const isArchived = group.archived_at !== null

  return (
    <header className="flex flex-wrap items-start gap-3 sm:gap-4">
      <GroupKindIcon kind={group.kind} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="grid justify-items-start gap-1">
          <h1 className="min-w-0 max-w-full break-words font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
            {group.name}
          </h1>
          {isArchived ? <Badge variant="secondary">Archived</Badge> : null}
        </div>
        <div className="mt-2 flex items-center gap-2 text-muted-foreground text-sm">
          <AvatarStack people={members} size="sm" />
          <span>
            {pluralize(members.length, "person", "people")} ·{" "}
            {groupKind(group.kind).label}
          </span>
        </div>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <Button onClick={onAddExpense}>
          <Plus />
          Add expense
        </Button>
        {showSettleUp ? (
          <Button onClick={onSettleUp} variant="outline">
            <HandCoins />
            Settle up
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button aria-label="More actions" size="icon" variant="outline" />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem
              render={<Link to={`/app/groups/${group.id}/balances`} />}
            >
              <Scale />
              Balances &amp; totals
            </DropdownMenuItem>
            <DropdownMenuItem
              render={<Link to={`/app/groups/${group.id}/settings`} />}
            >
              <Settings2 />
              Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onCopyInvite}>
              <Link2 />
              Copy invite link
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              render={
                <a download href={groupExportCsvUrl(group.id)} rel="noreferrer">
                  <Download />
                  Export CSV
                </a>
              }
            />
            <DropdownMenuItem render={<Link to={groupImportUrl(group.id)} />}>
              <Upload />
              Import CSV
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {isArchived ? (
              <DropdownMenuItem disabled={isArchiving} onClick={onUnarchive}>
                <Undo2 />
                Unarchive group
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled={isArchiving} onClick={onArchive}>
                <Archive />
                Archive group
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setReportOpen(true)}>
              Report group
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ReportDialog
        kind="group"
        onOpenChange={setReportOpen}
        open={reportOpen}
        targetId={group.id}
        title="Report group"
      />
    </header>
  )
}
