"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  FileText,
  Lock,
  Plus,
  Receipt,
  Repeat,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AttachmentDTO,
  CategoryDTO,
  CreateExpenseInput,
  ExpenseDTO,
  GroupDetailDTO,
  SplitMethod,
  UpdateExpenseInput,
} from "@chipin/contracts";
import { CURRENCIES, getCurrency } from "@chipin/domain";
import { ApiRequestError, apiClient, errorMessage } from "@/lib/api-client";
import { inputToMinor, minorToInput, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { CategoryIcon } from "@/components/ledger/category-icon";
import { ProRequiredNote } from "@/components/ledger/bits";
import {
  computePayers,
  computeSplit,
  itemsTotalMinor,
  seedParticipants,
  type EditorItem,
  type EditorParticipant,
  type PayerEntry,
} from "./compute";

export interface EditorMember {
  memberId: string;
  name: string;
  avatarColor: string;
  avatarUrl: string | null;
  userId: string | null;
  isGhost: boolean;
}

export interface EditorGroup {
  id: string;
  name: string;
  emoji: string;
  currency: string;
  defaultSplitMethod: SplitMethod;
}

export interface ExpenseEditorProps {
  mode: "create" | "edit";
  expenseId?: string;
  currentUserId: string;
  canUseRecurring: boolean;
  canUseAttachments: boolean;
  canUseMultiCurrency: boolean;
  groups: EditorGroup[];
  categories: CategoryDTO[];
  initialGroupId: string | null;
  initialMembers: EditorMember[];
  initialGroup: GroupDetailDTO | null;
  expense: ExpenseDTO | null;
}

const SPLIT_MODES: { value: SplitMethod; label: string }[] = [
  { value: "equal", label: "Equally" },
  { value: "shares", label: "Shares" },
  { value: "percent", label: "Percent" },
  { value: "exact", label: "Exact" },
  { value: "adjustment", label: "Adjust" },
  { value: "itemized", label: "Items" },
];

const FREQUENCIES = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
] as const;

type Frequency = (typeof FREQUENCIES)[number]["value"];

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Math.random().toString(36).slice(2);
}

function todayInput(): string {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

function dateInputFrom(value: string | undefined): string {
  if (!value) return todayInput();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return todayInput();
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function toOption(member: GroupDetailDTO["members"][number]): EditorMember {
  return {
    memberId: member.memberId,
    name: member.name,
    avatarColor: member.avatarColor,
    avatarUrl: member.avatarUrl,
    userId: member.userId,
    isGhost: member.isGhost,
  };
}

function initialParticipants(members: EditorMember[], expense: ExpenseDTO | null, currency: string): EditorParticipant[] {
  const seeded = seedParticipants(members, currency, 0);
  if (!expense) return seeded;
  const shares = new Map(expense.shares.map((share) => [share.member.memberId, share]));
  return seeded.map((participant) => {
    const share = shares.get(participant.memberId);
    if (!share) return { ...participant, checked: false };
    return {
      ...participant,
      checked: true,
      shares: expense.splitMethod === "shares" ? String(share.weight) : participant.shares,
      percent: expense.splitMethod === "percent" ? String(share.weight) : participant.percent,
      exact: expense.splitMethod === "exact" ? minorToInput(share.amountMinor, currency) : participant.exact,
      adjustment: expense.splitMethod === "adjustment" ? minorToInput(share.weight, currency) : participant.adjustment,
    };
  });
}

function initialItems(expense: ExpenseDTO | null, currency: string): EditorItem[] {
  if (!expense || expense.items.length === 0) return [];
  return expense.items.map((item) => ({
    id: item.id,
    name: item.name,
    amount: minorToInput(item.amountMinor, currency),
    sharedBy: item.sharedBy.map((member) => member.memberId),
  }));
}

function Section({ title, description, action, children }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl leading-tight">{title}</h2>
          {description ? <p className="mt-0.5 text-[0.8125rem] text-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </Card>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1 flex items-start gap-1 text-[0.75rem] text-coral">
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

function ProHint({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber/25 bg-amber-soft/50 px-3 py-2 text-[0.75rem] text-ink-soft">
      <Badge tone="amber" className="gap-1">
        <Lock className="size-3" /> Pro
      </Badge>
      <span>{children}</span>
      <Link href="/pro" className="font-medium text-green-deep underline underline-offset-2">
        Upgrade
      </Link>
    </div>
  );
}

export function ExpenseEditor({
  mode,
  expenseId,
  currentUserId,
  canUseRecurring,
  canUseAttachments,
  canUseMultiCurrency,
  groups,
  categories,
  initialGroupId,
  initialMembers,
  initialGroup,
  expense,
}: ExpenseEditorProps) {
  const router = useRouter();
  const initialCurrency = expense?.currency ?? initialGroup?.currency ?? groups.find((group) => group.id === initialGroupId)?.currency ?? "USD";
  const cache = useRef<Map<string, EditorMember[]>>(new Map());
  if (initialGroupId) cache.current.set(initialGroupId, initialMembers);

  const [groupId, setGroupId] = useState<string>(initialGroupId ?? "");
  const [groupCurrency, setGroupCurrency] = useState<string>(initialGroup?.currency ?? initialCurrency);
  const [currency, setCurrency] = useState<string>(initialCurrency);
  const [members, setMembers] = useState<EditorMember[]>(initialMembers);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? minorToInput(expense.amountMinor, expense.currency) : "");
  const [date, setDate] = useState(dateInputFrom(expense?.spentAt));
  const [categoryId, setCategoryId] = useState(expense?.category?.id ?? "");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [reimbursable, setReimbursable] = useState(expense?.reimbursable ?? false);
  const [method, setMethod] = useState<SplitMethod>(expense?.splitMethod ?? initialGroup?.defaultSplitMethod ?? "equal");
  const [participants, setParticipants] = useState<EditorParticipant[]>(() =>
    initialParticipants(initialMembers, expense, initialCurrency),
  );
  const [items, setItems] = useState<EditorItem[]>(() => initialItems(expense, initialCurrency));
  const [multiplePayers, setMultiplePayers] = useState(Boolean(expense && expense.payers.length > 1));
  const [singlePayerId, setSinglePayerId] = useState(() => {
    if (expense && expense.payers.length === 1) return expense.payers[0]?.member.memberId ?? "";
    return initialMembers.find((member) => member.userId === currentUserId)?.memberId ?? initialMembers[0]?.memberId ?? "";
  });
  const [payerEntries, setPayerEntries] = useState<PayerEntry[]>(() =>
    expense && expense.payers.length > 1
      ? expense.payers.map((payer) => ({ memberId: payer.member.memberId, amount: minorToInput(payer.amountMinor, initialCurrency) }))
      : [],
  );
  const [repeatOn, setRepeatOn] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [repeatInterval, setRepeatInterval] = useState("1");
  const [repeatEnd, setRepeatEnd] = useState("");
  const [attachments, setAttachments] = useState<AttachmentDTO[]>(expense?.attachments ?? []);
  const [receiptPending, setReceiptPending] = useState(false);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [proRequired, setProRequired] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const amountMinor = method === "itemized" ? itemsTotalMinor(items, currency) : (inputToMinor(amount, currency) ?? 0);
  const computation = useMemo(
    () => computeSplit({ method, amountMinor, currency, participants, items }),
    [method, amountMinor, currency, participants, items],
  );
  const payerComputation = useMemo(
    () => computePayers({ amountMinor, currency, multiple: multiplePayers, singleMemberId: singlePayerId, entries: payerEntries }),
    [amountMinor, currency, multiplePayers, singlePayerId, payerEntries],
  );
  const shareByMember = useMemo(
    () => new Map(computation.shares.map((share) => [share.memberId, share.amountMinor])),
    [computation],
  );
  const me = members.find((member) => member.userId === currentUserId);
  const myShareMinor = me ? (shareByMember.get(me.memberId) ?? 0) : 0;
  const symbol = getCurrency(currency).symbol;
  const selectedGroup = groups.find((group) => group.id === groupId) ?? null;
  const multiCurrency = groupId !== "" && currency !== groupCurrency;

  async function loadGroupMembers(nextGroupId: string): Promise<EditorMember[]> {
    const cached = cache.current.get(nextGroupId);
    if (cached) return cached;
    setLoadingMembers(true);
    try {
      const detail = await apiClient<GroupDetailDTO>("/groups/" + nextGroupId);
      const options = detail.members.map(toOption);
      cache.current.set(nextGroupId, options);
      return options;
    } finally {
      setLoadingMembers(false);
    }
  }

  async function changeGroup(nextGroupId: string) {
    setGroupId(nextGroupId);
    setFieldErrors({});
    setProRequired(false);
    if (!nextGroupId) {
      setMembers([]);
      setParticipants([]);
      setPayerEntries([]);
      setSinglePayerId("");
      return;
    }
    const summary = groups.find((group) => group.id === nextGroupId);
    try {
      const nextMembers = await loadGroupMembers(nextGroupId);
      setMembers(nextMembers);
      setParticipants(seedParticipants(nextMembers, summary?.currency ?? currency, 0));
      setPayerEntries([]);
      setSinglePayerId(nextMembers.find((member) => member.userId === currentUserId)?.memberId ?? nextMembers[0]?.memberId ?? "");
      setItems([]);
      if (summary) {
        setCurrency(summary.currency);
        setGroupCurrency(summary.currency);
        setMethod(summary.defaultSplitMethod);
      }
    } catch (caught) {
      toast.error("Could not load that group: " + errorMessage(caught));
      setMembers([]);
    }
  }

  const bootstrapped = useRef(false);
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    if (initialGroupId && initialMembers.length === 0) void changeGroup(initialGroupId);
    // Only runs once: the group is only loaded here when the server could not supply its members.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function changeMethod(next: SplitMethod) {
    if (next === method) return;
    if (next === "itemized" && items.length === 0 && amountMinor > 0) {
      const sharedBy = participants.filter((participant) => participant.checked).map((participant) => participant.memberId);
      setItems([{ id: makeId(), name: "Items", amount: minorToInput(amountMinor, currency), sharedBy }]);
    }
    const seeds = seedParticipants(participants, currency, amountMinor);
    setParticipants((current) =>
      current.map((participant, index) => ({
        ...participant,
        shares: participant.shares || seeds[index]?.shares || "1",
        percent: participant.percent || seeds[index]?.percent || "",
        exact: participant.exact || seeds[index]?.exact || "",
        adjustment: participant.adjustment || minorToInput(0, currency),
      })),
    );
    setMethod(next);
  }

  function updateParticipant(memberId: string, patch: Partial<EditorParticipant>) {
    setParticipants((current) => current.map((participant) => (participant.memberId === memberId ? { ...participant, ...patch } : participant)));
  }

  function toggleAll(checked: boolean) {
    setParticipants((current) => current.map((participant) => ({ ...participant, checked })));
  }

  function switchToMultiplePayers() {
    setMultiplePayers(true);
    setPayerEntries(
      members.map((member) => ({
        memberId: member.memberId,
        amount: member.memberId === singlePayerId && amountMinor > 0 ? minorToInput(amountMinor, currency) : "",
      })),
    );
  }

  async function uploadReceipt(files: FileList | null) {
    if (!files || files.length === 0 || !expenseId) return;
    setReceiptPending(true);
    try {
      const uploaded: AttachmentDTO[] = [];
      for (const file of Array.from(files).slice(0, 4)) {
        const body = new FormData();
        body.append("file", file);
        const response = await fetch("/api/expenses/" + expenseId + "/attachments", { method: "POST", body });
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(payload?.error?.message ?? "Upload failed");
        }
        const payload = (await response.json().catch(() => null)) as AttachmentDTO | null;
        if (payload) uploaded.push(payload);
      }
      setAttachments((current) => [...current, ...uploaded]);
      toast.success("Receipt attached");
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setReceiptPending(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setProRequired(false);
    const nextErrors: Record<string, string> = {};
    if (!groupId) nextErrors.groupId = "Choose a group for this expense.";
    if (!description.trim()) nextErrors.description = "Add a short description.";
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) nextErrors.amountMinor = "Enter an amount greater than zero.";
    if (computation.error) nextErrors.shares = computation.error;
    if (payerComputation.error) nextErrors.payers = payerComputation.error;
    if (method === "itemized" && items.some((item) => item.sharedBy.length === 0)) {
      nextErrors.items = "Assign every item to at least one person.";
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFormError("Check the highlighted fields before saving.");
      return;
    }

    const body: CreateExpenseInput = {
      groupId,
      description: description.trim(),
      amountMinor,
      currency,
      spentAt: new Date(date + "T12:00:00").toISOString(),
      categoryId: categoryId || null,
      notes: notes.trim() === "" ? null : notes.trim(),
      reimbursable,
      splitMethod: method,
      payers: payerComputation.payers,
      shares: computation.shares.map((share) => ({
        memberId: share.memberId,
        amountMinor: share.amountMinor,
        weight: share.weight,
        checked: true,
      })),
      ...(method === "itemized"
        ? {
            items: items.map((item) => ({
              name: item.name.trim() || "Item",
              amountMinor: inputToMinor(item.amount, currency) ?? 0,
              sharedBy: item.sharedBy,
            })),
          }
        : {}),
      ...(mode === "create" && repeatOn && canUseRecurring
        ? {
            recurring: {
              frequency,
              interval: Math.max(1, Math.min(365, Number.parseInt(repeatInterval, 10) || 1)),
              endDate: repeatEnd ? new Date(repeatEnd + "T12:00:00").toISOString() : null,
            },
          }
        : {}),
    };

    setPending(true);
    try {
      const saved = await apiClient<ExpenseDTO>(mode === "edit" ? "/expenses/" + expenseId : "/expenses", {
        method: mode === "edit" ? "PATCH" : "POST",
        body: body as UpdateExpenseInput,
      });
      toast.success(mode === "edit" ? "Expense updated" : "Expense added");
      router.push("/groups/" + (saved.groupId ?? groupId));
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        if (caught.code === "pro_required") {
          setProRequired(true);
          setFormError(caught.message);
        } else {
          if (caught.payload?.error.fields) setFieldErrors(caught.payload.error.fields);
          setFormError(caught.message);
        }
      } else {
        setFormError(errorMessage(caught));
      }
    } finally {
      setPending(false);
    }
  }

  const backHref = groupId ? "/groups/" + groupId : "/expenses";
  const checked = participants.filter((participant) => participant.checked);

  return (
    <form onSubmit={submit} noValidate className="grid w-full min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-5">
        <Card className="p-5">
          <div>
            <Label htmlFor="expense-amount">Amount</Label>
            <div className="flex flex-wrap items-baseline gap-2 border-b border-line-strong pb-2 focus-within:border-green">
              <span className="font-display text-3xl leading-none text-muted" aria-hidden="true">{symbol}</span>
              <input
                id="expense-amount"
                inputMode="decimal"
                value={method === "itemized" ? minorToInput(itemsTotalMinor(items, currency), currency) : amount}
                onChange={(event) => setAmount(event.target.value)}
                readOnly={method === "itemized"}
                placeholder="0.00"
                className="numeric min-w-0 flex-1 bg-transparent font-display text-[2.6rem] leading-none tracking-tight outline-none placeholder:text-muted/35"
                aria-invalid={Boolean(fieldErrors.amountMinor)}
                aria-describedby={fieldErrors.amountMinor ? "expense-amount-error" : undefined}
                required
              />
              <div className="w-24 sm:w-28">
                <Label htmlFor="expense-currency" className="sr-only">Currency</Label>
                <Select value={currency} onValueChange={setCurrency}>
                  <SelectTrigger id="expense-currency" className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((option) => (
                      <SelectItem key={option.code} value={option.code}>
                        {option.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {method === "itemized" ? <p className="mt-1.5 text-[0.75rem] text-muted">The total comes from the items below.</p> : null}
            <div id="expense-amount-error">
              <FieldError message={fieldErrors.amountMinor} />
            </div>
            {multiCurrency && !canUseMultiCurrency ? <ProHint>Expenses in another currency are a Pro feature.</ProHint> : null}
            {multiCurrency && canUseMultiCurrency ? (
              <p className="mt-1.5 text-[0.75rem] text-muted">Converted into {groupCurrency} at the rate recorded when you save.</p>
            ) : null}
          </div>

          <div className="mt-5">
            <Label htmlFor="expense-description">Description</Label>
            <Input
              id="expense-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Dinner at the harbour"
              maxLength={200}
              aria-invalid={Boolean(fieldErrors.description)}
              required
            />
            <FieldError message={fieldErrors.description} />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="expense-group">Group</Label>
              <Select value={groupId} onValueChange={changeGroup} disabled={mode === "edit"}>
                <SelectTrigger id="expense-group" aria-invalid={Boolean(fieldErrors.groupId)}>
                  <SelectValue placeholder="Choose a group" />
                </SelectTrigger>
                <SelectContent>
                  {groups.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.emoji} {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {mode === "edit" ? <p className="mt-1 text-[0.6875rem] text-muted">An expense stays in the group it was added to.</p> : null}
              <FieldError message={fieldErrors.groupId} />
            </div>
            <div>
              <Label htmlFor="expense-date">Date</Label>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <Input id="expense-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="pl-9" required />
              </div>
              <FieldError message={fieldErrors.spentAt} />
            </div>
          </div>

          {groupId === "" ? (
            <p className="mt-3 rounded-xl bg-paper-deep/60 px-3 py-2 text-[0.75rem] text-muted">
              Every expense lives in a group. Pick one to load its people and currency.
            </p>
          ) : null}
        </Card>

        <Section title="Category" description="One tap sets the icon used across the ledger.">
          <div role="group" aria-label="Category" className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
            <button
              type="button"
              onClick={() => setCategoryId("")}
              aria-pressed={categoryId === ""}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[0.6875rem] transition-colors",
                categoryId === "" ? "border-green bg-green-soft" : "border-line bg-card hover:bg-paper-deep",
              )}
            >
              <span className="grid size-9 place-items-center rounded-xl bg-paper-deep text-muted">
                <Receipt className="size-4" aria-hidden="true" />
              </span>
              <span className="w-full truncate text-center">None</span>
            </button>
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => setCategoryId(category.id)}
                aria-pressed={categoryId === category.id}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[0.6875rem] transition-colors",
                  categoryId === category.id ? "border-green bg-green-soft" : "border-line bg-card hover:bg-paper-deep",
                )}
              >
                <CategoryIcon category={category} size={36} />
                <span className="w-full truncate text-center">{category.name}</span>
              </button>
            ))}
          </div>
          {categories.length === 0 ? (
            <p className="mt-2 text-[0.75rem] text-muted">No categories yet — the expense can still be saved without one.</p>
          ) : null}
          <FieldError message={fieldErrors.categoryId} />
        </Section>

        <Section
          title="Paid by"
          description="One person, or a few who each put in part of the total."
          action={
            <div role="group" aria-label="Number of payers" className="flex rounded-xl border border-line bg-paper-deep/60 p-0.5">
              <button
                type="button"
                aria-pressed={!multiplePayers}
                onClick={() => setMultiplePayers(false)}
                className={cn("rounded-lg px-2.5 py-1 text-[0.75rem] font-medium", !multiplePayers ? "bg-card text-ink shadow-sm" : "text-muted")}
              >
                One
              </button>
              <button
                type="button"
                aria-pressed={multiplePayers}
                onClick={switchToMultiplePayers}
                className={cn("rounded-lg px-2.5 py-1 text-[0.75rem] font-medium", multiplePayers ? "bg-card text-ink shadow-sm" : "text-muted")}
              >
                Split
              </button>
            </div>
          }
        >
          {loadingMembers ? <p className="text-[0.8125rem] text-muted">Loading people…</p> : null}
          {members.length === 0 && !loadingMembers ? (
            <p className="text-[0.8125rem] text-muted">Choose a group to load the people who can pay.</p>
          ) : null}

          {!multiplePayers ? (
            <div>
              <Label htmlFor="expense-payer">Who paid?</Label>
              <Select value={singlePayerId} onValueChange={setSinglePayerId}>
                <SelectTrigger id="expense-payer">
                  <SelectValue placeholder="Choose a person" />
                </SelectTrigger>
                <SelectContent>
                  {members.map((member) => (
                    <SelectItem key={member.memberId} value={member.memberId}>
                      {member.name}{member.userId === currentUserId ? " (you)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <ul className="space-y-2">
              {members.map((member) => {
                const entry = payerEntries.find((payer) => payer.memberId === member.memberId);
                return (
                  <li key={member.memberId} className="flex flex-wrap items-center gap-2">
                    <Avatar name={member.name} color={member.avatarColor} src={member.avatarUrl} size={26} />
                    <span className="min-w-0 flex-1 truncate text-[0.8125rem]">
                      {member.name}{member.userId === currentUserId ? <span className="ml-1 text-[0.6875rem] text-muted">you</span> : null}
                    </span>
                    <div className="relative w-28">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted" aria-hidden="true">{symbol}</span>
                      <Input
                        inputMode="decimal"
                        value={entry?.amount ?? ""}
                        onChange={(event) => {
                          const value = event.target.value;
                          setPayerEntries((current) => {
                            const exists = current.some((payer) => payer.memberId === member.memberId);
                            if (exists) {
                              return current.map((payer) => (payer.memberId === member.memberId ? { ...payer, amount: value } : payer));
                            }
                            return [...current, { memberId: member.memberId, amount: value }];
                          });
                        }}
                        placeholder="0.00"
                        aria-label={"Amount paid by " + member.name}
                        className="numeric h-9 pl-7 text-right"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {multiplePayers && amountMinor > 0 ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper-deep/60 px-3 py-2 text-[0.75rem]">
              <span className="text-muted">
                Paid {money(Math.max(0, amountMinor - (payerComputation.unallocatedMinor ?? 0)), currency)} of {money(amountMinor, currency)}
              </span>
              <span className={payerComputation.unallocatedMinor === 0 ? "text-green-deep" : "text-coral"}>
                {payerComputation.unallocatedMinor === 0
                  ? "Balances"
                  : money(Math.abs(payerComputation.unallocatedMinor ?? 0), currency) + (payerComputation.unallocatedMinor && payerComputation.unallocatedMinor > 0 ? " unpaid" : " over")}
              </span>
            </div>
          ) : null}
          <FieldError message={fieldErrors.payers ?? payerComputation.error ?? undefined} />
        </Section>

        <Section
          title="Split between"
          description="Everyone checked shares this expense. The method decides how."
          action={
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => toggleAll(true)}>
                All
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => toggleAll(false)}>
                None
              </Button>
            </div>
          }
        >
          <div role="group" aria-label="Split method" className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-paper-deep/60 p-1 sm:grid-cols-6">
            {SPLIT_MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                aria-pressed={method === mode.value}
                onClick={() => changeMethod(mode.value)}
                className={cn(
                  "rounded-lg px-2 py-1.5 text-[0.75rem] font-medium transition-colors",
                  method === mode.value ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <ul className="mt-3 divide-y divide-line">
            {participants.length === 0 ? (
              <li className="py-3 text-[0.8125rem] text-muted">No people yet. Choose a group above.</li>
            ) : null}
            {participants.map((participant) => {
              const member = members.find((entry) => entry.memberId === participant.memberId);
              if (!member) return null;
              const share = shareByMember.get(participant.memberId) ?? 0;
              return (
                <li key={participant.memberId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={participant.checked}
                      onChange={(event) => updateParticipant(participant.memberId, { checked: event.target.checked })}
                      className="size-4 shrink-0 rounded border-line-strong accent-green"
                    />
                    <Avatar name={member.name} color={member.avatarColor} src={member.avatarUrl} size={26} />
                    <span className="min-w-0 truncate text-[0.8125rem]">
                      {member.name}
                      {member.userId === currentUserId ? <span className="ml-1 text-[0.6875rem] text-muted">you</span> : null}
                    </span>
                  </label>

                  {participant.checked && method !== "equal" ? (
                    <div className="relative w-24">
                      {method === "percent" ? (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted" aria-hidden="true">%</span>
                      ) : method === "shares" ? null : (
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted" aria-hidden="true">{symbol}</span>
                      )}
                      <Input
                        inputMode="decimal"
                        value={
                          method === "shares"
                            ? participant.shares
                            : method === "percent"
                              ? participant.percent
                              : method === "exact"
                                ? participant.exact
                                : participant.adjustment
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          if (method === "shares") updateParticipant(participant.memberId, { shares: value });
                          else if (method === "percent") updateParticipant(participant.memberId, { percent: value });
                          else if (method === "exact") updateParticipant(participant.memberId, { exact: value });
                          else updateParticipant(participant.memberId, { adjustment: value });
                        }}
                        aria-label={
                          member.name + (method === "shares" ? " shares" : method === "percent" ? " percent" : method === "exact" ? " exact amount" : " adjustment")
                        }
                        className={cn("numeric h-9 text-right", method !== "shares" && method !== "percent" ? "pl-7" : "")}
                        placeholder={method === "adjustment" ? "0.00" : method === "shares" ? "1" : "0"}
                      />
                    </div>
                  ) : null}

                  <span className={cn("numeric w-20 shrink-0 text-right text-[0.8125rem] font-medium", participant.checked ? "text-ink" : "text-muted/60")}>
                    {participant.checked ? money(share, currency) : "—"}
                  </span>
                </li>
              );
            })}
          </ul>

          <div
            role="status"
            aria-live="polite"
            className={cn(
              "mt-3 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[0.75rem]",
              computation.error ? "bg-coral-soft text-coral" : "bg-green-soft/70 text-green-deep",
            )}
          >
            {computation.error ? <AlertCircle className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
            <span>{computation.error ?? computation.hint ?? "Balanced"}</span>
            {computation.unallocatedMinor !== null && computation.unallocatedMinor !== 0 ? (
              <span className="numeric ml-auto">{money(Math.abs(computation.unallocatedMinor), currency)} {computation.unallocatedMinor > 0 ? "unassigned" : "over"}</span>
            ) : null}
          </div>
          {checked.length > 0 && !computation.error ? (
            <p className="mt-1.5 text-[0.6875rem] text-muted">
              {checked.length} {checked.length === 1 ? "person" : "people"} · {money(computation.shares.reduce((sum, share) => sum + share.amountMinor, 0), currency)} of {money(amountMinor, currency)} allocated
            </p>
          ) : null}
          <FieldError message={fieldErrors.shares} />
        </Section>

        {method === "itemized" ? (
          <Section
            title="Items"
            description="Assign each line to the people who shared it."
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setItems((current) => [
                    ...current,
                    { id: makeId(), name: "", amount: "", sharedBy: checked.map((participant) => participant.memberId) },
                  ])
                }
              >
                <Plus className="size-3.5" /> Add item
              </Button>
            }
          >
            {items.length === 0 ? (
              <p className="text-[0.8125rem] text-muted">Add the first item — a shared starter, a taxi, a tax line.</p>
            ) : (
              <ul className="space-y-3">
                {items.map((item, index) => (
                  <li key={item.id} className="rounded-xl border border-line p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={item.name}
                        onChange={(event) => setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, name: event.target.value } : entry)))}
                        placeholder={"Item " + (index + 1)}
                        aria-label={"Item " + (index + 1) + " name"}
                        className="h-9 min-w-0 flex-1"
                        maxLength={120}
                      />
                      <div className="relative w-28">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted" aria-hidden="true">{symbol}</span>
                        <Input
                          inputMode="decimal"
                          value={item.amount}
                          onChange={(event) => setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, amount: event.target.value } : entry)))}
                          placeholder="0.00"
                          aria-label={"Item " + (index + 1) + " amount"}
                          className="numeric h-9 pl-7 text-right"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
                        aria-label={"Remove item " + (index + 1)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {participants.filter((participant) => participant.checked).map((participant) => {
                        const member = members.find((entry) => entry.memberId === participant.memberId);
                        if (!member) return null;
                        const assigned = item.sharedBy.includes(member.memberId);
                        return (
                          <button
                            key={member.memberId}
                            type="button"
                            aria-pressed={assigned}
                            onClick={() =>
                              setItems((current) =>
                                current.map((entry) =>
                                  entry.id === item.id
                                    ? {
                                        ...entry,
                                        sharedBy: assigned
                                          ? entry.sharedBy.filter((memberId) => memberId !== member.memberId)
                                          : [...entry.sharedBy, member.memberId],
                                      }
                                    : entry,
                                ),
                              )
                            }
                            className={cn(
                              "rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium transition-colors",
                              assigned ? "border-green bg-green-soft text-green-deep" : "border-line bg-card text-muted hover:bg-paper-deep",
                            )}
                          >
                            {member.name.split(" ")[0]}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[0.75rem]">
              <span className="text-muted">Items total {money(itemsTotalMinor(items, currency), currency)}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setItems((current) => [
                    ...current,
                    { id: makeId(), name: "Tax or tip", amount: "", sharedBy: checked.map((participant) => participant.memberId) },
                  ])
                }
              >
                Add tax or tip
              </Button>
            </div>
            <FieldError message={fieldErrors.items ?? undefined} />
          </Section>
        ) : null}

        <Section title="Notes and options" description="Anything the ledger should remember.">
          <div>
            <Label htmlFor="expense-notes">Notes (optional)</Label>
            <Textarea
              id="expense-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Who ordered what, the booking reference, a reminder…"
              maxLength={4000}
              rows={3}
            />
          </div>
          <div className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-line bg-paper-deep/40 p-3">
            <div>
              <Label htmlFor="expense-reimbursable" className="mb-0">Reimbursable</Label>
              <p className="text-[0.75rem] text-muted">Mark this if someone should be repaid in full, not netted off.</p>
            </div>
            <Switch id="expense-reimbursable" aria-label="Reimbursable" checked={reimbursable} onCheckedChange={setReimbursable} />
          </div>
        </Section>

        <Section title="Repeat" description="Turn a one-off into a recurring expense.">
          {!canUseRecurring ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper-deep/40 p-3">
              <div className="flex items-center gap-2">
                <Repeat className="size-4 text-muted" aria-hidden="true" />
                <div>
                  <p className="text-[0.8125rem] font-medium">Recurring expenses</p>
                  <p className="text-[0.75rem] text-muted">Rent, subscriptions, the weekly cleaner.</p>
                </div>
              </div>
              <Badge tone="amber" className="gap-1">
                <Lock className="size-3" /> Pro
              </Badge>
            </div>
          ) : mode === "edit" ? (
            <p className="text-[0.8125rem] text-muted">
              {expense?.recurringId
                ? "This expense belongs to a recurring series. Manage the schedule from Recurring."
                : "Recurring schedules are set when an expense is created."}
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="expense-repeat" className="mb-0">Repeat this expense</Label>
                <Switch id="expense-repeat" aria-label="Repeat this expense" checked={repeatOn} onCheckedChange={setRepeatOn} />
              </div>
              {repeatOn ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="expense-frequency">Frequency</Label>
                    <Select value={frequency} onValueChange={(value) => setFrequency(value as Frequency)}>
                      <SelectTrigger id="expense-frequency">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FREQUENCIES.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="expense-interval">Every</Label>
                    <Input
                      id="expense-interval"
                      type="number"
                      min={1}
                      max={365}
                      value={repeatInterval}
                      onChange={(event) => setRepeatInterval(event.target.value)}
                      className="numeric"
                    />
                  </div>
                  <div>
                    <Label htmlFor="expense-repeat-end">Until (optional)</Label>
                    <Input id="expense-repeat-end" type="date" value={repeatEnd} onChange={(event) => setRepeatEnd(event.target.value)} />
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </Section>

        <Section title="Receipt" description="Attach a photo or PDF for the paper trail.">
          {!canUseAttachments ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper-deep/40 p-3">
              <div className="flex items-center gap-2">
                <Upload className="size-4 text-muted" aria-hidden="true" />
                <div>
                  <p className="text-[0.8125rem] font-medium">Receipt uploads</p>
                  <p className="text-[0.75rem] text-muted">Images and PDFs, stored with the expense.</p>
                </div>
              </div>
              <Badge tone="amber" className="gap-1">
                <Lock className="size-3" /> Pro
              </Badge>
            </div>
          ) : !expenseId ? (
            <p className="rounded-xl border border-dashed border-line-strong/80 bg-paper-deep/30 px-3 py-4 text-[0.8125rem] text-muted">
              Save the expense first, then attach the receipt from its page.
            </p>
          ) : (
            <div>
              <label
                htmlFor="expense-receipt"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  void uploadReceipt(event.dataTransfer.files);
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong/80 bg-paper-deep/30 px-4 py-8 text-center transition-colors hover:border-green/40 focus-within:ring-2 focus-within:ring-green/20"
              >
                <Upload className="size-5 text-muted" aria-hidden="true" />
                <span className="text-[0.8125rem] font-medium">Drop a receipt or choose a file</span>
                <span className="text-[0.6875rem] text-muted">PNG, JPG or PDF up to 10 MB</span>
                <input
                  id="expense-receipt"
                  type="file"
                  accept="image/*,application/pdf"
                  className="sr-only"
                  onChange={(event) => {
                    void uploadReceipt(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              {receiptPending ? <p className="mt-2 text-[0.75rem] text-muted">Uploading…</p> : null}
              {attachments.length > 0 ? (
                <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
                  {attachments.map((attachment) => (
                    <li key={attachment.id} className="flex items-center gap-2 px-3 py-2">
                      <FileText className="size-4 text-muted" aria-hidden="true" />
                      <a href={attachment.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[0.8125rem] text-green-deep underline underline-offset-2">
                        {attachment.filename}
                      </a>
                      <span className="text-[0.6875rem] text-muted">{Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </Section>
      </div>

      <aside className="min-w-0 space-y-3 lg:sticky lg:top-4 lg:self-start">
        <Card className="p-5">
          <h2 className="font-display text-xl leading-tight">Summary</h2>
          <dl className="mt-3 space-y-2 text-[0.8125rem]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Group</dt>
              <dd className="min-w-0 truncate font-medium">{selectedGroup ? selectedGroup.emoji + " " + selectedGroup.name : "None"}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Total</dt>
              <dd className="numeric font-medium">{money(amountMinor, currency)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Your share</dt>
              <dd className="numeric font-semibold text-green-deep">{money(myShareMinor, currency)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">People</dt>
              <dd className="numeric">{checked.length}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Paid by</dt>
              <dd className="truncate text-right font-medium">
                {multiplePayers
                  ? payerComputation.payers.length + " payers"
                  : members.find((member) => member.memberId === singlePayerId)?.name ?? "—"}
              </dd>
            </div>
          </dl>

          {proRequired ? (
            <div className="mt-3">
              <ProRequiredNote message={formError ?? "This expense uses a Pro feature. Upgrade to save it."} />
            </div>
          ) : formError ? (
            <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-xl bg-coral-soft px-3 py-2 text-[0.8125rem] text-coral">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {formError}
            </p>
          ) : null}

          <div className="mt-4 space-y-2">
            <Button type="submit" className="w-full" loading={pending}>
              {mode === "edit" ? "Save changes" : "Add expense"}
            </Button>
            <Button type="button" variant="ghost" className="w-full" asChild>
              <Link href={backHref}>Cancel</Link>
            </Button>
          </div>
          <p className="mt-3 flex items-center justify-center gap-1 text-[0.6875rem] text-muted">
            <CheckCircle2 className="size-3" aria-hidden="true" />
            Amounts stay balanced to the cent.
          </p>
        </Card>

        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-[0.75rem] font-medium text-ink-soft">
            <Users className="size-3.5" aria-hidden="true" /> {members.length} {members.length === 1 ? "person" : "people"} in this group
          </p>
          <p className="mt-1 text-[0.6875rem] text-muted">Everyone can see this expense, its comments, and its receipt.</p>
        </Card>
      </aside>
    </form>
  );
}
