import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Check } from "lucide-react"
import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"
import { toast } from "sonner"

import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { parseMinor } from "~/features/expense-editor/editor-state"
import {
  deleteV1GroupsByGroupIdItemizedDraftsByDraftId,
  deleteV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim,
  postV1GroupsByGroupIdItemizedDraftsByDraftIdConfirm,
  postV1GroupsByGroupIdItemizedDraftsByDraftIdFinish,
  putV1GroupsByGroupIdItemizedDraftsByDraftId,
  putV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim,
  useGetV1GroupsByGroupIdItemizedDrafts,
  useGetV1GroupsByGroupIdItemizedDraftsByDraftId,
} from "~/generated/api/client"
import type {
  DraftBody,
  GroupMemberBody,
  UpdateDraftRequestBody,
} from "~/generated/api/model"
import { fromMinor } from "~/lib/money"
import { pluralize } from "~/lib/plural"

const draftParam = "itemized-draft"

export function ItemizedDrafts({
  groupId,
  members,
  meId,
}: {
  groupId: string
  members: GroupMemberBody[]
  meId: string
}) {
  const [search, setSearch] = useSearchParams()
  const selected = search.get(draftParam) ?? ""
  const list = useGetV1GroupsByGroupIdItemizedDrafts(groupId)
  const detail = useGetV1GroupsByGroupIdItemizedDraftsByDraftId(
    groupId,
    selected,
    {
      query: {
        enabled: selected !== "",
        refetchInterval: 5000,
        refetchOnWindowFocus: true,
      },
    }
  )
  const drafts = list.data?.status === 200 ? list.data.data.drafts : []
  const draft = detail.data?.status === 200 ? detail.data.data : undefined
  const postedId = draft?.posted_expense_id
  useEffect(() => {
    if (selected && postedId) {
      setSearch(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete(draftParam)
          next.set("expense", postedId)
          return next
        },
        { replace: true }
      )
    }
  }, [postedId, selected, setSearch])

  const select = (id: string) => {
    setSearch(
      (current) => {
        const next = new URLSearchParams(current)
        if (id) {
          next.delete("expense")
          next.set(draftParam, id)
        } else {
          next.delete(draftParam)
        }
        return next
      },
      { replace: true }
    )
  }

  return (
    <>
      {drafts.length > 0 ? (
        <section className="mt-5 space-y-2">
          <h2 className="font-medium text-sm">Waiting for claims</h2>
          {drafts.map((item) => (
            <button
              className="flex min-h-11 w-full items-center justify-between gap-3 border-border border-b text-left"
              key={item.id}
              onClick={() => select(item.id)}
              type="button"
            >
              <span>
                {item.description}
                <span className="block text-muted-foreground text-xs">
                  {item.allocated_item_count} of {item.items.length} items
                  allocated
                </span>
              </span>
              <Money amountMinor={item.total_minor} currency={item.currency} />
            </button>
          ))}
        </section>
      ) : null}
      <Dialog
        open={selected !== ""}
        onOpenChange={(open) => {
          if (!open) select("")
        }}
      >
        <DialogContent>
          <DialogHeader className="shrink-0">
            <DialogTitle className="break-words">
              {draft?.description ?? "Itemized expense draft"}
            </DialogTitle>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto px-6 pb-6">
            {detail.isError ? (
              <p role="alert">This draft could not be loaded.</p>
            ) : null}
            {draft && !postedId ? (
              <DraftClaims
                key={draft.id}
                draft={draft}
                meId={meId}
                members={members}
                onCancel={() => select("")}
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function DraftClaims({
  draft,
  meId,
  members,
  onCancel,
}: {
  draft: DraftBody
  meId: string
  members: GroupMemberBody[]
  onCancel: () => void
}) {
  const client = useQueryClient()
  const [person, setPerson] = useState("")
  const [editing, setEditing] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const creator = meId === draft.creator_id
  const actingId = person || meId
  const included = draft.participant_ids.includes(actingId)
  const confirmed = draft.confirmed_person_ids.includes(actingId)
  const allItemsAllocated = draft.allocated_item_count === draft.items.length
  const remainingConfirmations =
    draft.participant_ids.length - draft.confirmed_person_ids.length
  const placeholders = creator
    ? members.filter(
        (member) =>
          member.is_placeholder && draft.participant_ids.includes(member.id)
      )
    : []
  const name = (id: string) =>
    id === meId
      ? "You"
      : (members.find((member) => member.id === id)?.name ?? "Former member")
  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => client.invalidateQueries(),
    onError: (error) => {
      toast.error(error.message)
      void client.invalidateQueries()
    },
  })
  const finish = useMutation({
    mutationFn: (revision: number) =>
      postV1GroupsByGroupIdItemizedDraftsByDraftIdFinish(
        draft.group_id,
        draft.id,
        { revision }
      ),
    onSettled: () => client.invalidateQueries(),
  })
  const busy = change.isPending || finish.isPending

  const setClaim = (itemId: string, claimed: boolean) => {
    const operation = claimed
      ? deleteV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim
      : putV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim
    change.mutate(() =>
      operation(
        draft.group_id,
        draft.id,
        itemId,
        person ? { person_id: person } : undefined
      )
    )
  }

  if (editing) {
    return (
      <EditDraft
        draft={draft}
        members={members}
        disabled={busy}
        onClose={() => setEditing(false)}
        onSave={(data) =>
          change.mutate(
            () =>
              putV1GroupsByGroupIdItemizedDraftsByDraftId(
                draft.group_id,
                draft.id,
                data
              ),
            { onSuccess: () => setEditing(false) }
          )
        }
      />
    )
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {draft.allocated_item_count} of {draft.items.length} items allocated ·{" "}
          {remainingConfirmations === 0
            ? "Everyone confirmed"
            : `${pluralize(remainingConfirmations, "person", "people")} still to confirm`}
        </p>
        <Money amountMinor={draft.total_minor} currency={draft.currency} />
      </div>
      {placeholders.length > 0 ? (
        <label className="flex items-center gap-2 text-sm">
          Claim as
          <select
            className="rounded-md border p-2"
            value={person}
            onChange={(event) => setPerson(event.target.value)}
          >
            <option value="">Yourself</option>
            {placeholders.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <ul className="space-y-2">
        {draft.items.map((item) => {
          const claimed = item.person_ids.includes(actingId)
          return (
            <li key={item.id}>
              <label className="flex min-h-11 w-full items-center gap-3 rounded-full border px-3 text-left focus-within:ring-2 focus-within:ring-ring has-[:enabled]:hover:bg-muted">
                <input
                  aria-label={item.name}
                  checked={claimed}
                  className="sr-only"
                  disabled={!included || busy}
                  onChange={() => setClaim(item.id, claimed)}
                  type="checkbox"
                />
                <span
                  aria-hidden="true"
                  className="grid size-5 shrink-0 place-items-center rounded-full border"
                >
                  {claimed ? <Check className="size-3.5" /> : null}
                </span>
                <span className="min-w-0 flex-1 break-words">
                  {item.name}
                  <span className="block text-muted-foreground text-xs">
                    {item.person_ids.map(name).join(", ") || "Unclaimed"}
                  </span>
                </span>
                <Money
                  amountMinor={item.amount_minor}
                  currency={draft.currency}
                />
              </label>
            </li>
          )
        })}
      </ul>
      {allItemsAllocated && draft.estimated_shares.length > 0 ? (
        <div className="space-y-1 text-sm">
          <h3 className="font-medium">Estimated shares</h3>
          {draft.estimated_shares.map((share) => (
            <div className="flex justify-between gap-2" key={share.person_id}>
              <span>{name(share.person_id)}</span>
              <Money amountMinor={share.owed_minor} currency={draft.currency} />
            </div>
          ))}
        </div>
      ) : null}
      {included ? (
        <Button
          disabled={confirmed || busy}
          onClick={() =>
            change.mutate(() =>
              postV1GroupsByGroupIdItemizedDraftsByDraftIdConfirm(
                draft.group_id,
                draft.id,
                { revision: draft.revision, person_id: person || undefined }
              )
            )
          }
        >
          {person
            ? `${confirmed ? "Confirmed" : "Confirm"} for ${name(person)}`
            : confirmed
              ? "Confirmed"
              : "Done claiming"}
        </Button>
      ) : null}
      {creator ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={remainingConfirmations > 0 || busy}
              onClick={() => finish.mutate(draft.revision)}
            >
              Finish expense
            </Button>
            {finish.error && finish.variables === draft.revision ? (
              <p className="text-destructive text-sm" role="alert">
                {finish.error.message}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => setEditing(true)}
            >
              Edit draft
            </Button>
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => setCancelOpen(true)}
            >
              Cancel draft
            </Button>
          </div>
        </>
      ) : null}
      {cancelOpen ? (
        <div className="space-y-2 rounded-md border p-3">
          <p>Discard this draft and its claims?</p>
          <div className="flex gap-2">
            <Button
              disabled={busy}
              variant="destructive"
              onClick={() =>
                change.mutate(
                  () =>
                    deleteV1GroupsByGroupIdItemizedDraftsByDraftId(
                      draft.group_id,
                      draft.id,
                      { revision: draft.revision }
                    ),
                  { onSuccess: onCancel }
                )
              }
            >
              Discard draft
            </Button>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep draft
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function EditDraft({
  draft,
  members,
  disabled,
  onSave,
  onClose,
}: {
  draft: DraftBody
  members: GroupMemberBody[]
  disabled: boolean
  onSave: (body: UpdateDraftRequestBody) => void
  onClose: () => void
}) {
  const [revision] = useState(draft.revision)
  const [description, setDescription] = useState(draft.description)
  const [items, setItems] = useState(() =>
    draft.items.map((item) => ({
      id: item.id,
      key: item.id,
      name: item.name,
      amount: fromMinor(item.amount_minor, draft.currency),
      shared: item.shared,
    }))
  )
  const [participants, setParticipants] = useState(() =>
    draft.participant_ids.filter((id) =>
      members.some((member) => !member.is_deleted && member.id === id)
    )
  )
  const [extras, setExtras] = useState(
    fromMinor(draft.extras_minor, draft.currency)
  )
  const [error, setError] = useState("")
  const [payer, setPayer] = useState(
    draft.payers.length === 1 ? (draft.payers[0]?.person_id ?? "") : ""
  )
  const updateItem = (key: string, patch: Partial<(typeof items)[number]>) =>
    setItems(
      items.map((item) => (item.key === key ? { ...item, ...patch } : item))
    )
  const save = () => {
    const lines = items.map((item) => ({
      id: item.id || undefined,
      name: item.name.trim(),
      shared: item.shared,
      amount_minor: parseMinor(item.amount, draft.currency) ?? 0,
    }))
    const extraAmount = parseMinor(extras || "0", draft.currency)
    if (
      !description.trim() ||
      !participants.length ||
      !lines.length ||
      lines.some((item) => !item.name || item.amount_minor <= 0) ||
      extraAmount === null ||
      extraAmount < 0
    ) {
      setError(
        "Add a description, eligible participants, and a positive amount for every item."
      )
      return
    }
    const total = lines.reduce(
      (sum, item) => sum + item.amount_minor,
      extraAmount
    )
    onSave({
      category: draft.category,
      currency: draft.currency,
      date: draft.date,
      description,
      extras_minor: extraAmount,
      items: lines,
      notes: draft.notes,
      participant_ids: participants,
      payers: payer ? [{ person_id: payer, paid_minor: total }] : draft.payers,
      revision,
      total_minor: total,
    })
  }
  return (
    <div className="space-y-3">
      <Input
        aria-label="Description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      {items.map((item) => (
        <div
          className="grid grid-cols-[1fr_6rem_auto] items-center gap-2"
          key={item.key}
        >
          <Input
            aria-label="Item name"
            value={item.name}
            onChange={(event) =>
              updateItem(item.key, { name: event.target.value })
            }
          />
          <Input
            aria-label="Item amount"
            inputMode="decimal"
            value={item.amount}
            onChange={(event) =>
              updateItem(item.key, { amount: event.target.value })
            }
          />
          <Button
            aria-label="Remove item"
            variant="ghost"
            onClick={() =>
              setItems(items.filter((line) => item.key !== line.key))
            }
          >
            Remove
          </Button>
          <label className="col-span-full flex gap-2 text-sm">
            <input
              checked={item.shared}
              onChange={(event) =>
                updateItem(item.key, { shared: event.target.checked })
              }
              type="checkbox"
            />
            Split among everyone
          </label>
        </div>
      ))}
      <Button
        variant="outline"
        onClick={() =>
          setItems([
            ...items,
            {
              id: "",
              key: crypto.randomUUID(),
              name: "",
              amount: "",
              shared: false,
            },
          ])
        }
      >
        Add item
      </Button>
      <Input
        aria-label="Tax, tip and fees"
        inputMode="decimal"
        value={extras}
        onChange={(event) => setExtras(event.target.value)}
      />
      <fieldset className="flex flex-wrap gap-2">
        <legend>Included people</legend>
        {members
          .filter((member) => !member.is_deleted)
          .map((member) => (
            <label className="flex gap-1" key={member.id}>
              <input
                checked={participants.includes(member.id)}
                type="checkbox"
                onChange={(event) =>
                  setParticipants(
                    event.target.checked
                      ? [...participants, member.id]
                      : participants.filter((id) => id !== member.id)
                  )
                }
              />
              {member.name}
            </label>
          ))}
      </fieldset>
      <label className="flex gap-2">
        Payer
        <select
          value={payer}
          onChange={(event) => setPayer(event.target.value)}
        >
          <option value="">Keep recorded payers</option>
          {members
            .filter((member) => !member.is_deleted)
            .map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
        </select>
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <Button disabled={disabled} onClick={save}>
          Save changes
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Back
        </Button>
      </div>
    </div>
  )
}
