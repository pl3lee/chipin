import {
  defaultWeightRows,
  formatPercent,
  isEqualSplit,
  parseWeight,
  weightPreview,
  weightsDiffer,
} from "@chipin/core/default-split"
import type {
  GroupBalancesResponseBody,
  GroupBody,
} from "@chipin/core/generated/model"
import { groupDeleteState } from "@chipin/core/group-archive"
import { INVITE_COPY_FAILED } from "@chipin/core/group-invite"
import { GROUP_KINDS, type GroupKind } from "@chipin/core/group-kind"
import { displayName } from "@chipin/core/person"
import type { SectionState } from "@chipin/core/section-error"
import {
  simplifyPreview,
  simplifyToggleLabel,
} from "@chipin/core/simplify-debts"
import { useQueryClient } from "@tanstack/react-query"
import {
  Archive,
  Copy,
  RotateCw,
  Trash2,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import { type ReactNode, useId, useRef, useState } from "react"
import { Link, useNavigate } from "react-router"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { SectionError } from "~/components/section-error"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import { Switch } from "~/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  usePatchV1GroupsByGroupId,
  usePostV1GroupsByGroupIdInviteRotate,
} from "~/generated/api/client"
import { toDebtLines } from "./group-balance"
import { GROUP_KIND_ICONS } from "./group-kind-icon"
import { copyToClipboard } from "./group-links"
import { GroupMembersCard } from "./group-members-card"
import { useGroupArchive } from "./use-group-archive"
import { useGroupInviteUrl } from "./use-invite-url"

export type GroupSettingsProps = {
  balances: SectionState<GroupBalancesResponseBody>
  group: GroupBody
  meId: string
}

function SettingsCard({
  action,
  children,
  title,
}: {
  action?: ReactNode
  children: ReactNode
  title: string
}) {
  const titleId = useId()

  return (
    <Card aria-labelledby={titleId} className="gap-4 py-5" role="region">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle id={titleId}>{title}</CardTitle>
          {action}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function GroupDetailsCard({ group }: { group: GroupBody }) {
  const queryClient = useQueryClient()
  const update = usePatchV1GroupsByGroupId()
  const [name, setName] = useState(group.name)
  const [kind, setKind] = useState<GroupKind>(
    GROUP_KINDS.some((entry) => entry.id === group.kind)
      ? (group.kind as GroupKind)
      : "other"
  )
  const [currency, setCurrency] = useState(group.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const isDirty =
    name.trim() !== group.name ||
    kind !== group.kind ||
    currency !== group.default_currency

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed.length === 0) {
      setNameError("Give the group a name.")
      return
    }
    if (trimmed.length > 80) {
      setNameError("Keep the name under 80 characters.")
      return
    }

    setFormError(null)
    try {
      await update.mutateAsync({
        data: { default_currency: currency, kind, name: trimmed },
        groupId: group.id,
      })
      await queryClient.invalidateQueries()
      toast.success("Group updated.")
    } catch (error) {
      setFormError(errorMessage(error))
    }
  }

  return (
    <SettingsCard title="Group details">
      <form
        className="grid w-full min-w-0 gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Field data-invalid={Boolean(nameError)}>
          <FieldLabel htmlFor="group-name">Name</FieldLabel>
          <Input
            aria-invalid={Boolean(nameError)}
            className="w-full min-w-0"
            id="group-name"
            maxLength={80}
            onChange={(event) => {
              setName(event.target.value)
              setNameError(null)
            }}
            value={name}
          />
          {nameError ? <FieldError>{nameError}</FieldError> : null}
        </Field>

        <Field className="min-w-0">
          <FieldLabel>Kind</FieldLabel>
          <ToggleGroup
            className="grid w-full grid-cols-2 gap-1 sm:flex sm:w-fit"
            onValueChange={(value) => {
              const next = value[0]
              if (next && GROUP_KINDS.some((entry) => entry.id === next)) {
                setKind(next as GroupKind)
              }
            }}
            value={[kind]}
          >
            {GROUP_KINDS.map((entry) => {
              const Icon = GROUP_KIND_ICONS[entry.id]

              return (
                <ToggleGroupItem
                  className="min-h-11 w-full min-w-0 justify-center px-2 text-xs sm:min-h-8 sm:w-auto sm:shrink-0 sm:px-3 sm:text-sm"
                  key={entry.id}
                  value={entry.id}
                >
                  <Icon />
                  {entry.label}
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </Field>

        <Field className="min-w-0">
          <FieldLabel>Default currency</FieldLabel>
          <CurrencyCombobox
            disabled={update.isPending}
            onChange={setCurrency}
            value={currency}
          />
        </Field>

        {formError ? (
          <Alert variant="destructive">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex items-center gap-3">
          <Button
            disabled={!isDirty || update.isPending}
            type="submit"
            variant={isDirty ? "default" : "secondary"}
          >
            {update.isPending ? "Saving..." : "Save changes"}
          </Button>
          {!isDirty ? (
            <span className="text-muted-foreground text-sm">
              Everything is saved.
            </span>
          ) : null}
        </div>
      </form>
    </SettingsCard>
  )
}

function SimplifyDebtsCard({
  group,
  meId,
}: {
  group: GroupBody
  meId: string
}) {
  const queryClient = useQueryClient()
  const update = usePatchV1GroupsByGroupId({
    mutation: { onSuccess: () => queryClient.invalidateQueries() },
  })
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [targetMode, setTargetMode] = useState<boolean | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const previewOpenRef = useRef(false)
  const applying = useRef(false)
  const currentQuery = useGetV1GroupsByGroupIdBalances(group.id)
  const alternateQuery = useGetV1GroupsByGroupIdBalances(group.id, {
    simplify: group.simplify_debts ? "false" : "true",
  })
  const currentBalances =
    currentQuery.data?.status === 200 ? currentQuery.data.data : null
  const preview = simplifyPreview({
    alternate: {
      balances:
        alternateQuery.data?.status === 200 ? alternateQuery.data.data : null,
      failed: alternateQuery.isError,
      fetching: alternateQuery.isFetching,
      pending: alternateQuery.isPending,
      retry: () => void alternateQuery.refetch(),
    },
    current: {
      balances: currentBalances,
      failed: currentQuery.isError,
      fetching: currentQuery.isFetching,
      pending: currentQuery.isPending,
      retry: () => void currentQuery.refetch(),
    },
    savedMode: group.simplify_debts,
  })
  const ready = preview.state === "ready" && preview.targetMode === targetMode
  const changeLine =
    preview.state === "ready"
      ? preview.count === 0
        ? "No suggested payments change."
        : preview.count === 1
          ? "1 suggested payment changes."
          : `${preview.count} suggested payments change.`
      : null

  const liveContent = {
    beforeCount: currentBalances?.debts?.length ?? 0,
    changeLine,
    error: previewError,
    preview,
    ready,
  }
  const [retainedContent, setRetainedContent] = useState<
    typeof liveContent | null
  >(null)
  const content = retainedContent ?? liveContent
  const previewDebts =
    content.ready && content.preview.state === "ready"
      ? toDebtLines(content.preview.debts)
      : []
  const canApply =
    previewOpen &&
    ready &&
    !update.isPending &&
    !currentQuery.isFetching &&
    !alternateQuery.isFetching

  const closePreview = () => {
    if (!previewOpenRef.current) return

    previewOpenRef.current = false
    setRetainedContent((retained) => retained ?? liveContent)
    setPreviewOpen(false)
  }

  const apply = async () => {
    if (
      !previewOpenRef.current ||
      !canApply ||
      targetMode === null ||
      applying.current
    ) {
      return
    }

    applying.current = true
    setRetainedContent({ ...liveContent, error: null })
    setPreviewError(null)
    try {
      await update.mutateAsync({
        data: { simplify_debts: targetMode },
        groupId: group.id,
      })
      closePreview()
      toast.success(
        targetMode
          ? "Debts are now simplified."
          : "Debts now follow each expense."
      )
    } catch (error) {
      setRetainedContent(null)
      setPreviewError(errorMessage(error))
    } finally {
      applying.current = false
    }
  }

  const openPreview = () => {
    if (previewOpenRef.current || applying.current) return

    previewOpenRef.current = true
    setRetainedContent(null)
    setPreviewError(null)
    setTargetMode(!group.simplify_debts)
    setPreviewOpen(true)
  }

  return (
    <SettingsCard
      action={
        <label
          className="flex min-h-11 cursor-pointer items-center gap-2"
          htmlFor="simplify-debts"
        >
          <span className="text-muted-foreground text-xs">
            {group.simplify_debts ? "On" : "Off"}
          </span>
          <span className="flex min-w-11 items-center justify-end">
            <Switch
              aria-haspopup="dialog"
              aria-label="Simplify debts"
              checked={group.simplify_debts}
              className="after:-inset-y-3"
              disabled={update.isPending}
              id="simplify-debts"
              onCheckedChange={openPreview}
            />
          </span>
        </label>
      }
      title="Simplify debts"
    >
      <p className="text-muted-foreground text-sm">
        {changeLine ? <>{changeLine} </> : null}
        <button
          aria-haspopup="dialog"
          className="inline-flex min-h-11 min-w-11 items-center text-foreground underline underline-offset-4 hover:text-accent-foreground"
          onClick={openPreview}
          type="button"
        >
          Preview
        </button>
      </p>

      <Dialog
        onOpenChange={(open, details) => {
          if (!open) {
            if (applying.current) {
              details.cancel()
            } else {
              closePreview()
            }
          }
        }}
        onOpenChangeComplete={(open) => {
          if (!open && !previewOpenRef.current) {
            setRetainedContent(null)
            setTargetMode(null)
            setPreviewError(null)
          }
        }}
        open={previewOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suggested payments after this change</DialogTitle>
            <DialogDescription>
              Each person’s net balance stays the same.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-3 px-6 pb-6" inert={!previewOpen}>
            {content.preview.state === "failed" ? (
              <SectionError
                onRetry={content.preview.retry}
                retrying={content.preview.retrying}
                section="preview"
              />
            ) : content.preview.state === "loading" ? (
              <p role="status">Loading preview…</p>
            ) : !content.ready ? (
              <p role="status">This debt setting has already changed.</p>
            ) : (
              <>
                <div className="text-muted-foreground">
                  <p>{content.changeLine}</p>
                  <p>
                    Suggested payments before: {content.beforeCount}. After:{" "}
                    {previewDebts.length}.
                  </p>
                </div>
                {previewDebts.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    Nobody owes anybody.
                  </p>
                ) : (
                  <ul className="grid gap-1">
                    {previewDebts.map((debt) => {
                      const iOwe = debt.from.id === meId
                      const owesMe = debt.to.id === meId
                      return (
                        <li
                          className="flex items-baseline justify-between gap-3 text-sm"
                          key={debt.from.id + debt.to.id + debt.currency}
                        >
                          <span>
                            {iOwe ? (
                              <>You owe {displayName(debt.to, meId)}</>
                            ) : owesMe ? (
                              <>{displayName(debt.from, meId)} owes you</>
                            ) : (
                              <>
                                {displayName(debt.from, meId)} owes{" "}
                                {displayName(debt.to, meId)}
                              </>
                            )}
                          </span>
                          <Money
                            amountMinor={debt.amountMinor}
                            className="shrink-0 font-medium"
                            currency={debt.currency}
                            tone={iOwe ? "owe" : owesMe ? "owed" : "muted"}
                          />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </>
            )}
            {content.error ? (
              <Alert variant="destructive">
                <AlertDescription>{content.error}</AlertDescription>
              </Alert>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <span className="sr-only" role="status">
              {update.isPending ? "Saving changes…" : ""}
            </span>
            <Button
              disabled={!previewOpen || update.isPending}
              onClick={() => {
                if (!applying.current) {
                  closePreview()
                }
              }}
              variant="ghost"
            >
              Cancel
            </Button>
            <Button disabled={!canApply} onClick={() => void apply()}>
              {simplifyToggleLabel(targetMode === false)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsCard>
  )
}

function DefaultSplitCard({ group, meId }: { group: GroupBody; meId: string }) {
  const queryClient = useQueryClient()
  const update = usePatchV1GroupsByGroupId()
  const members = group.members ?? []
  const rows = defaultWeightRows(members)
  const savedWeights = rows.map((row) => ({
    personId: row.member.id,
    weight: row.weight,
  }))
  const savedEqual = isEqualSplit(savedWeights)
  const [mode, setMode] = useState<"equal" | "weighted">(
    savedEqual ? "equal" : "weighted"
  )
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const weights = savedWeights.map((entry) => ({
    personId: entry.personId,
    weight: parseWeight(draft?.[entry.personId] ?? String(entry.weight)),
  }))
  const invalid = weights.some((entry) => entry.weight === null)
  const parsed = weights.map((entry) => ({
    personId: entry.personId,
    weight: entry.weight ?? 0,
  }))
  const preview = new Map(
    weightPreview(
      mode === "equal"
        ? savedWeights.map((entry) => ({ ...entry, weight: 1 }))
        : parsed
    ).map((entry) => [entry.personId, entry.percent])
  )
  const isDirty =
    mode === "equal" ? !savedEqual : weightsDiffer(parsed, savedWeights)

  const selectMode = (next: "equal" | "weighted") => {
    if (next === mode) {
      return
    }
    setMode(next)
    setFormError(null)
    if (next === "equal") {
      setDraft(
        Object.fromEntries(savedWeights.map((entry) => [entry.personId, "1"]))
      )
    } else {
      setDraft(null)
    }
  }

  const save = async () => {
    if (invalid && mode === "weighted") {
      return
    }

    setFormError(null)
    const nextWeights =
      mode === "equal"
        ? []
        : parsed.map((entry) => ({
            person_id: entry.personId,
            weight: entry.weight,
          }))
    try {
      await update.mutateAsync({
        data: { default_weights: nextWeights },
        groupId: group.id,
      })
      await queryClient.invalidateQueries()
      setDraft(null)
      toast.success(
        mode === "equal"
          ? "Default split is equal."
          : "Default split weights saved."
      )
    } catch (error) {
      setFormError(errorMessage(error))
    }
  }

  return (
    <SettingsCard title="Default split">
      <ToggleGroup
        aria-label="Default split method"
        className="w-fit"
        onValueChange={(value) => {
          const next = value[0]
          if (next === "equal" || next === "weighted") {
            selectMode(next)
          }
        }}
        value={[mode]}
      >
        <ToggleGroupItem
          className="min-h-11 px-3 text-sm sm:min-h-8"
          value="equal"
        >
          Equal
        </ToggleGroupItem>
        <ToggleGroupItem
          className="min-h-11 px-3 text-sm sm:min-h-8"
          value="weighted"
        >
          Weighted
        </ToggleGroupItem>
      </ToggleGroup>

      <ul className="mt-3 divide-y divide-border/70">
        {rows.map(({ member, weight }) => (
          <li
            className="flex flex-wrap items-center gap-3 py-2.5"
            key={member.id}
          >
            <PersonAvatar
              id={member.id}
              isPlaceholder={member.is_placeholder}
              name={member.name}
              size="sm"
            />
            <span className="min-w-0 flex-1 truncate text-sm">
              {displayName(member, meId)}
            </span>
            <span className="text-muted-foreground text-xs tabular-nums">
              {formatPercent(preview.get(member.id) ?? 0)}
            </span>
            {mode === "weighted" ? (
              <Input
                aria-label={`Default weight for ${displayName(member, meId)}`}
                className="h-11 w-16 text-right sm:h-9"
                inputMode="numeric"
                onChange={(event) => {
                  const value = event.target.value
                  setDraft((current) => ({
                    ...(current ??
                      Object.fromEntries(
                        savedWeights.map((saved) => [
                          saved.personId,
                          String(saved.weight),
                        ])
                      )),
                    [member.id]: value,
                  }))
                }}
                value={draft?.[member.id] ?? String(weight)}
              />
            ) : null}
          </li>
        ))}
      </ul>

      {mode === "weighted" && invalid ? (
        <p className="mt-2 text-destructive text-xs">
          Weights are positive whole numbers.
        </p>
      ) : null}

      {formError ? (
        <Alert className="mt-3" variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="mt-3 flex items-center gap-3">
        <Button
          disabled={invalid || !isDirty || update.isPending}
          onClick={() => {
            void save()
          }}
          variant={isDirty ? "default" : "secondary"}
        >
          {update.isPending ? "Saving..." : "Save changes"}
        </Button>
        {isDirty ? (
          <button
            className="text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => {
              setDraft(null)
              setMode(savedEqual ? "equal" : "weighted")
              setFormError(null)
            }}
            type="button"
          >
            Reset
          </button>
        ) : (
          <span className="text-muted-foreground text-sm">
            Everything is saved.
          </span>
        )}
      </div>
    </SettingsCard>
  )
}

function InviteCard({ group }: { group: GroupBody }) {
  const queryClient = useQueryClient()
  const rotate = usePostV1GroupsByGroupIdInviteRotate()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const inviteUrl = useGroupInviteUrl(group.invite_url)

  const copy = async () => {
    try {
      await copyToClipboard(inviteUrl)
      toast.success("Invite link copied.")
    } catch {
      toast.error(INVITE_COPY_FAILED)
    }
  }

  const rotateLink = async () => {
    setFormError(null)
    try {
      await rotate.mutateAsync({ groupId: group.id })
      await queryClient.invalidateQueries()
      toast.success("Invite link rotated. The old link no longer works.")
      setConfirmOpen(false)
    } catch (error) {
      setFormError(errorMessage(error))
    }
  }

  return (
    <SettingsCard title="Invite link">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div
          className="flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-md border border-input bg-card px-3 transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/25 sm:h-10"
          title={inviteUrl}
        >
          <input
            aria-label="Invite link"
            className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none"
            readOnly
            value={inviteUrl}
          />
        </div>
        <div className="flex gap-2">
          <Button
            onClick={() => {
              void copy()
            }}
            variant="outline"
          >
            <Copy />
            Copy
          </Button>
          <Button onClick={() => setConfirmOpen(true)} variant="outline">
            <RotateCw />
            Rotate
          </Button>
        </div>
      </div>
      {formError ? (
        <Alert className="mt-3" variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <AlertDialog onOpenChange={setConfirmOpen} open={confirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotate the invite link?</AlertDialogTitle>
            <AlertDialogDescription>
              The current link stops working immediately. Anyone you already
              invited stays in the group.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={rotate.isPending}
              onClick={() => {
                void rotateLink()
              }}
            >
              {rotate.isPending ? "Rotating..." : "Rotate link"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  )
}

function DangerZoneCard({
  balances,
  group,
}: {
  balances: GroupSettingsProps["balances"]
  group: GroupBody
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const remove = useDeleteV1GroupsByGroupId()
  const { isPending: isArchiving, setArchived } = useGroupArchive(
    group.id,
    group.name
  )
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const isArchived = group.archived_at !== null
  const balancesData = balances.state === "ready" ? balances.data : null
  const balancesSettled =
    balancesData !== null &&
    (balancesData.members ?? []).every((member) =>
      (member.balances ?? []).every((balance) => balance.amount_minor === 0)
    )
  const deleteState = groupDeleteState({
    archived: isArchived,
    balancesSettled,
  })
  const canDelete = deleteState.allowed

  const deleteGroup = async () => {
    setDeleteError(null)
    try {
      await remove.mutateAsync({ groupId: group.id })
      await queryClient.invalidateQueries()
      toast.success(`${group.name} deleted.`)
      navigate("/app/groups")
    } catch (error) {
      setDeleteError(errorMessage(error))
    }
  }

  return (
    <Card className="gap-4 py-5">
      <CardContent className="divide-y divide-border/70">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <p className="font-medium text-sm">
              {isArchived ? "Unarchive this group" : "Archive this group"}
            </p>
            <p className="text-muted-foreground text-xs">
              {isArchived
                ? "It comes back to your active groups."
                : "You can unarchive it any time."}
            </p>
          </div>
          <Button
            disabled={isArchiving}
            onClick={() => {
              void setArchived(!isArchived)
            }}
            variant="outline"
          >
            {isArchived ? <Undo2 /> : <Archive />}
            {isArchived ? "Unarchive" : "Archive"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
          <div>
            <p className="font-medium text-sm">Delete this group</p>
            <p className="text-muted-foreground text-xs">{deleteState.hint}</p>
            {!balancesSettled ? (
              <Link
                className="mt-1 inline-flex min-h-11 min-w-11 items-center text-sm underline underline-offset-4"
                to={`/app/groups/${group.id}/balances`}
              >
                View balances
              </Link>
            ) : null}
          </div>
          <Button
            disabled={!canDelete}
            onClick={() => {
              setDeleteError(null)
              setConfirmOpen(true)
            }}
            variant={canDelete ? "destructive" : "secondary"}
          >
            <Trash2 />
            Delete group
          </Button>
        </div>

        {deleteError ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>Group not deleted</AlertTitle>
            <AlertDescription>{deleteError}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>

      <AlertDialog onOpenChange={setConfirmOpen} open={confirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {group.name} permanently?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Every expense, comment and receipt in this group is removed. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError ? (
            <div className="px-6">
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertDescription>{deleteError}</AlertDescription>
              </Alert>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={() => {
                void deleteGroup()
              }}
            >
              {remove.isPending ? "Deleting..." : "Delete group"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

export function GroupSettings({ balances, group, meId }: GroupSettingsProps) {
  const isArchived = group.archived_at !== null

  return (
    <div className="grid gap-4">
      {isArchived ? (
        <Alert>
          <Archive />
          <AlertTitle>This group is archived</AlertTitle>
          <AlertDescription>
            Its expenses and balances are kept, and you can still add expenses.
            Unarchive it to show it in your groups again.
          </AlertDescription>
        </Alert>
      ) : null}

      <GroupDetailsCard group={group} />
      <SimplifyDebtsCard group={group} meId={meId} />
      <DefaultSplitCard group={group} meId={meId} />
      <GroupMembersCard balances={balances} group={group} meId={meId} />
      <InviteCard group={group} />
      <DangerZoneCard balances={balances} group={group} />
    </div>
  )
}
