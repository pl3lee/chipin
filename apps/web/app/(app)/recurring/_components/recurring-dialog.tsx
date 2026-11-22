"use client";

import { useMemo, useState } from "react";
import type { RecurringDTO, SplitMethod } from "@chipin/contracts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProRequiredNote } from "@/components/insights/pro-gate";
import { categoryGlyph, type CategoryOption, type GroupWithMembers } from "@/components/insights/types";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";
import { inputToMinor, minorToInput } from "@/lib/format";

const FREQUENCIES: { value: RecurringDTO["frequency"]; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const SPLIT_MODES: { value: Extract<SplitMethod, "equal" | "shares" | "percent" | "exact">; label: string; hint: string }[] = [
  { value: "equal", label: "Equally", hint: "Same amount for everyone selected" },
  { value: "shares", label: "By shares", hint: "Weights like 2 : 1 : 1" },
  { value: "percent", label: "By percent", hint: "Percentages that add to 100" },
  { value: "exact", label: "Exact amounts", hint: "Type each person's amount" },
];

export function RecurringDialog({
  open,
  onOpenChange,
  groups,
  categories,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: GroupWithMembers[];
  categories: CategoryOption[];
  onCreated: () => void;
}) {
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const group = groups.find((candidate) => candidate.id === groupId) ?? groups[0];
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(group?.currency ?? "USD");
  const [categoryId, setCategoryId] = useState("");
  const [frequency, setFrequency] = useState<RecurringDTO["frequency"]>("monthly");
  const [interval, setInterval] = useState("1");
  const [endDate, setEndDate] = useState("");
  const [splitMode, setSplitMode] = useState<(typeof SPLIT_MODES)[number]["value"]>("equal");
  const [selected, setSelected] = useState<string[]>(group?.members.map((member) => member.memberId) ?? []);
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [payerId, setPayerId] = useState(group?.members.find((member) => member.isMe)?.memberId ?? group?.members[0]?.memberId ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proNotice, setProNotice] = useState<string | null>(null);

  const members = useMemo(() => group?.members ?? [], [group]);

  function pickGroup(nextId: string) {
    const next = groups.find((candidate) => candidate.id === nextId);
    setGroupId(nextId);
    setCurrency(next?.currency ?? currency);
    setSelected(next?.members.map((member) => member.memberId) ?? []);
    setWeights({});
    setPayerId(next?.members.find((member) => member.isMe)?.memberId ?? next?.members[0]?.memberId ?? "");
  }

  /**
   * Sensible defaults per split mode. Percent and exact defaults are allocated so they always add
   * up (remainder cents / tenths go to the first entries) — otherwise Create would fail on open.
   */
  function weightFor(memberId: string): string {
    const existing = weights[memberId];
    if (existing !== undefined) return existing;
    if (splitMode === "shares") return "1";

    const ids = selected.length > 0 ? selected : members.map((member) => member.memberId);
    const index = ids.indexOf(memberId);
    if (index < 0) return "";

    if (splitMode === "percent") {
      const base = Math.floor((1000 / ids.length)) / 10;
      const remainder = Math.round((100 - base * ids.length) * 10) / 10;
      return (index === 0 ? base + remainder : base).toFixed(1);
    }
    if (splitMode === "exact") {
      const total = inputToMinor(amount, currency);
      if (total === null || total <= 0) return "";
      const base = Math.floor(total / ids.length);
      const remainder = total - base * ids.length;
      return minorToInput(index < remainder ? base + 1 : base, currency);
    }
    return "";
  }

  function reset() {
    setDescription("");
    setAmount("");
    setCategoryId("");
    setFrequency("monthly");
    setInterval("1");
    setEndDate("");
    setSplitMode("equal");
    setWeights({});
    setSelected(group?.members.map((member) => member.memberId) ?? []);
    setError(null);
    setProNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setProNotice(null);

    if (!group) {
      setError("Recurring expenses need a group. Create one first.");
      return;
    }
    const amountMinor = inputToMinor(amount, currency);
    if (amountMinor === null || amountMinor <= 0) {
      setError("Enter an amount greater than zero, like 1200.00");
      return;
    }

    const participants = splitMode === "equal" ? selected : members.filter((member) => Number(weightFor(member.memberId)) > 0).map((member) => member.memberId);
    if (participants.length === 0) {
      setError("Choose at least one person to split with.");
      return;
    }

    let shares: { memberId: string; weight?: number; amountMinor?: number; checked?: boolean }[];
    if (splitMode === "equal") {
      shares = participants.map((memberId) => ({ memberId, checked: true }));
    } else if (splitMode === "shares") {
      shares = participants.map((memberId) => ({ memberId, weight: Number(weightFor(memberId)) || 1 }));
    } else if (splitMode === "percent") {
      const weightsTotal = participants.reduce((sum, memberId) => sum + Number(weightFor(memberId) || 0), 0);
      if (Math.abs(weightsTotal - 100) > 0.5) {
        setError(`Percentages add up to ${weightsTotal.toFixed(1)}% — they need to total 100%.`);
        return;
      }
      shares = participants.map((memberId) => ({ memberId, weight: Number(weightFor(memberId)) || 0 }));
    } else {
      let totalMinor = 0;
      shares = participants.map((memberId) => {
        const value = inputToMinor(weightFor(memberId), currency) ?? 0;
        totalMinor += value;
        return { memberId, amountMinor: value };
      });
      if (totalMinor !== amountMinor) {
        setError("Exact amounts must add up to the schedule total.");
        return;
      }
    }

    setPending(true);
    try {
      await apiClient("/recurring", {
        method: "POST",
        body: {
          groupId: group.id,
          description: description.trim(),
          amountMinor,
          currency,
          categoryId: categoryId || null,
          splitMethod: splitMode,
          payers: [{ memberId: payerId, amountMinor }],
          shares,
          frequency,
          interval: Math.max(1, Number(interval) || 1),
          endDate: endDate ? new Date(`${endDate}T12:00:00.000Z`).toISOString() : undefined,
        },
      });
      onCreated();
      onOpenChange(false);
      reset();
    } catch (caught) {
      const detail = describeError(caught);
      if (detail.unauthorized) return redirectToLogin();
      if (detail.proRequired) setProNotice(detail.message);
      else setError(detail.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) reset(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>New recurring expense</DialogTitle>
          <DialogDescription>
            Rent, a subscription, the cleaner — ChipIn posts the expense on schedule using this template.
          </DialogDescription>
        </DialogHeader>

        {groups.length === 0 ? (
          <p className="rounded-lg bg-paper-deep px-3 py-2 text-[0.8125rem] text-muted">
            Recurring expenses need a group. Create a group first, then come back.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <Field>
              <Label htmlFor="rec-description">Description</Label>
              <Input
                id="rec-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Rent"
                maxLength={200}
                required
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field>
                <Label htmlFor="rec-amount">Amount</Label>
                <Input
                  id="rec-amount"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="1200.00"
                  required
                  className="numeric"
                />
              </Field>
              <Field>
                <Label htmlFor="rec-currency">Currency</Label>
                <Input id="rec-currency" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))} maxLength={3} className="numeric uppercase" required />
              </Field>
              <Field>
                <Label htmlFor="rec-group">Group</Label>
                <Select value={groupId} onValueChange={pickGroup}>
                  <SelectTrigger id="rec-group"><SelectValue placeholder="Pick a group" /></SelectTrigger>
                  <SelectContent>
                    {groups.map((option) => (
                      <SelectItem key={option.id} value={option.id}>{option.emoji} {option.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <Label htmlFor="rec-category">Category</Label>
                <Select value={categoryId || "none"} onValueChange={(value) => setCategoryId(value === "none" ? "" : value)}>
                  <SelectTrigger id="rec-category"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No category</SelectItem>
                    {categories.map((category) => (
                      <SelectItem key={category.id} value={category.id}>{categoryGlyph(category.icon)} {category.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <Label htmlFor="rec-payer">Paid by</Label>
                <Select value={payerId} onValueChange={setPayerId}>
                  <SelectTrigger id="rec-payer"><SelectValue placeholder="Who pays?" /></SelectTrigger>
                  <SelectContent>
                    {members.map((member) => (
                      <SelectItem key={member.memberId} value={member.memberId}>
                        {member.name}{member.isMe ? " (you)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <fieldset className="rounded-xl border border-line p-3">
              <legend className="px-1 text-[0.75rem] font-medium text-ink-soft">Schedule</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field>
                  <Label htmlFor="rec-frequency">Frequency</Label>
                  <Select value={frequency} onValueChange={(value) => setFrequency(value as RecurringDTO["frequency"])}>
                    <SelectTrigger id="rec-frequency"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {FREQUENCIES.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <Label htmlFor="rec-interval">Every</Label>
                  <Input
                    id="rec-interval"
                    type="number"
                    min={1}
                    max={365}
                    value={interval}
                    onChange={(event) => setInterval(event.target.value)}
                    className="numeric"
                  />
                </Field>
                <Field>
                  <Label htmlFor="rec-end">Ends (optional)</Label>
                  <Input id="rec-end" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
                </Field>
              </div>
            </fieldset>

            <Field>
              <Label htmlFor="rec-split">Split</Label>
              <Select value={splitMode} onValueChange={(value) => { setSplitMode(value as typeof splitMode); setWeights({}); }}>
                <SelectTrigger id="rec-split"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SPLIT_MODES.map((mode) => (
                    <SelectItem key={mode.value} value={mode.value}>{mode.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[0.6875rem] text-muted">{SPLIT_MODES.find((mode) => mode.value === splitMode)?.hint}</p>
            </Field>

            <div className="rounded-xl border border-line">
              <p className="border-b border-line px-3 py-2 text-[0.6875rem] uppercase tracking-[0.1em] text-muted">Participants</p>
              <ul className="divide-y divide-line">
                {members.map((member) => {
                  const included = splitMode === "equal" ? selected.includes(member.memberId) : true;
                  return (
                    <li key={member.memberId} className="flex items-center gap-3 px-3 py-2">
                      {splitMode === "equal" ? (
                        <input
                          id={`rec-participant-${member.memberId}`}
                          type="checkbox"
                          checked={selected.includes(member.memberId)}
                          onChange={(event) =>
                            setSelected((current) =>
                              event.target.checked ? [...current, member.memberId] : current.filter((id) => id !== member.memberId),
                            )
                          }
                          className="size-4 rounded border-line-strong text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30"
                        />
                      ) : (
                        <span className="size-4" aria-hidden="true" />
                      )}
                      <label htmlFor={`rec-participant-${member.memberId}`} className="min-w-0 flex-1 truncate text-[0.8125rem]">
                        {member.name}
                        {member.isMe ? <span className="ml-1 text-[0.6875rem] text-muted">(you)</span> : null}
                      </label>
                      {splitMode !== "equal" && included ? (
                        <Input
                          aria-label={`${splitMode === "exact" ? "Amount" : splitMode === "percent" ? "Percent" : "Share"} for ${member.name}`}
                          value={weightFor(member.memberId)}
                          onChange={(event) => setWeights((current) => ({ ...current, [member.memberId]: event.target.value }))}
                          inputMode="decimal"
                          className="numeric h-8 w-20 text-right"
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>

            {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
            {proNotice ? <ProRequiredNote message={proNotice} /> : null}

            <DialogFooter>
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" size="sm" loading={pending}>Create schedule</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
