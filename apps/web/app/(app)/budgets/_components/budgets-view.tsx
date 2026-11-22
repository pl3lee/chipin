"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { BudgetDTO } from "@chipin/contracts";
import { Pencil, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProRequiredNote } from "@/components/insights/pro-gate";
import { ProgressRing } from "@/components/insights/progress-ring";
import { categoryGlyph, type CategoryOption, type GroupOption } from "@/components/insights/types";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";
import { inputToMinor, minorToInput, money } from "@/lib/format";
import { cn } from "@/lib/utils";

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "INR", "CHF", "SEK", "SGD", "NZD", "BRL", "MXN", "ZAR"];
const PERIODS: { value: BudgetDTO["period"]; label: string }[] = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

interface Draft {
  id?: string;
  name: string;
  amount: string;
  currency: string;
  period: BudgetDTO["period"];
  categoryId: string;
  groupId: string;
}

function emptyDraft(currency: string): Draft {
  return { name: "", amount: "", currency, period: "monthly", categoryId: "", groupId: "" };
}

function draftFrom(budget: BudgetDTO): Draft {
  return {
    id: budget.id,
    name: budget.name,
    amount: minorToInput(budget.amountMinor, budget.currency),
    currency: budget.currency,
    period: budget.period,
    categoryId: budget.category?.id ?? "",
    groupId: budget.groupId ?? "",
  };
}

export function BudgetsView({
  budgets,
  groups,
  categories,
  currency,
}: {
  budgets: BudgetDTO[];
  groups: GroupOption[];
  categories: CategoryOption[];
  currency: string;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<BudgetDTO | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proNotice, setProNotice] = useState<string | null>(null);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const amountMinor = inputToMinor(draft.amount, draft.currency);
    if (amountMinor === null || amountMinor <= 0) {
      setError("Enter an amount greater than zero, like 250.00");
      return;
    }
    setPending(true);
    setError(null);
    setProNotice(null);

    const body = {
      name: draft.name.trim() || "Budget",
      amountMinor,
      currency: draft.currency,
      period: draft.period,
      categoryId: draft.categoryId || null,
      groupId: draft.groupId || null,
    };

    try {
      if (draft.id) await apiClient(`/budgets/${draft.id}`, { method: "PATCH", body });
      else await apiClient("/budgets", { method: "POST", body });
      toast.success(draft.id ? "Budget updated" : "Budget created");
      setDraft(null);
      router.refresh();
    } catch (caught) {
      const detail = describeError(caught);
      if (detail.unauthorized) return redirectToLogin();
      if (detail.proRequired) setProNotice(detail.message);
      else setError(detail.message);
    } finally {
      setPending(false);
    }
  }

  async function remove(budget: BudgetDTO) {
    setPending(true);
    try {
      await apiClient(`/budgets/${budget.id}`, { method: "DELETE" });
      toast.success("Budget deleted");
      setDeleting(null);
      router.refresh();
    } catch (caught) {
      const detail = describeError(caught);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.75rem] text-muted">
          {budgets.length === 0 ? "No budgets yet" : `${budgets.length} active ${budgets.length === 1 ? "budget" : "budgets"}`}
        </p>
        <Button size="sm" onClick={() => { setDraft(emptyDraft(currency)); setError(null); }}>
          <Plus className="size-3.5" /> New budget
        </Button>
      </div>

      {proNotice ? <div className="mb-4"><ProRequiredNote message={proNotice} /></div> : null}

      {budgets.length === 0 ? (
        <EmptyState
          icon={<Target className="size-6" />}
          title="Nothing budgeted yet"
          description="Pick a monthly number for groceries, rent or a whole group. ChipIn tracks spend and tells you when you're running ahead of the month."
          action={<Button size="sm" onClick={() => setDraft(emptyDraft(currency))}><Plus className="size-3.5" /> Create a budget</Button>}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {budgets.map((budget) => (
            <BudgetCard
              key={budget.id}
              budget={budget}
              onEdit={() => { setDraft(draftFrom(budget)); setError(null); }}
              onDelete={() => setDeleting(budget)}
            />
          ))}
        </div>
      )}

      <Dialog open={Boolean(draft)} onOpenChange={(open) => { if (!open) setDraft(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit budget" : "New budget"}</DialogTitle>
            <DialogDescription>
              Budgets count every expense in the period — filtered by group and category if you set them.
            </DialogDescription>
          </DialogHeader>
          {draft ? (
            <form onSubmit={save} className="space-y-3">
              <Field>
                <Label htmlFor="budget-name">Name</Label>
                <Input
                  id="budget-name"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder="Groceries"
                  maxLength={80}
                  required
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <Label htmlFor="budget-amount">Amount</Label>
                  <Input
                    id="budget-amount"
                    value={draft.amount}
                    onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
                    inputMode="decimal"
                    placeholder="250.00"
                    required
                    className="numeric"
                  />
                </Field>
                <Field>
                  <Label htmlFor="budget-currency">Currency</Label>
                  <Select value={draft.currency} onValueChange={(value) => setDraft({ ...draft, currency: value })}>
                    <SelectTrigger id="budget-currency"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set([currency, ...CURRENCIES])).map((code) => (
                        <SelectItem key={code} value={code}>{code}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field>
                <Label htmlFor="budget-period">Period</Label>
                <Select value={draft.period} onValueChange={(value) => setDraft({ ...draft, period: value as BudgetDTO["period"] })}>
                  <SelectTrigger id="budget-period"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PERIODS.map((period) => (
                      <SelectItem key={period.value} value={period.value}>{period.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="budget-group">Group</Label>
                  <Select value={draft.groupId || "all"} onValueChange={(value) => setDraft({ ...draft, groupId: value === "all" ? "" : value })}>
                    <SelectTrigger id="budget-group"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Everything I can see</SelectItem>
                      {groups.map((group) => (
                        <SelectItem key={group.id} value={group.id}>{group.emoji} {group.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <Label htmlFor="budget-category">Category</Label>
                  <Select value={draft.categoryId || "any"} onValueChange={(value) => setDraft({ ...draft, categoryId: value === "any" ? "" : value })}>
                    <SelectTrigger id="budget-category"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">Any category</SelectItem>
                      {categories.map((category) => (
                        <SelectItem key={category.id} value={category.id}>{categoryGlyph(category.icon)} {category.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
              <DialogFooter>
                <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
                <Button type="submit" size="sm" loading={pending}>{draft.id ? "Save changes" : "Create budget"}</Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>The spend history stays — only the budget and its pace tracking go away.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>Keep it</Button>
            <Button variant="danger" size="sm" loading={pending} onClick={() => deleting && remove(deleting)}>Delete budget</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BudgetCard({ budget, onEdit, onDelete }: { budget: BudgetDTO; onEdit: () => void; onDelete: () => void }) {
  const over = budget.spentMinor > budget.amountMinor;
  const pace = budget.pacePct;
  const ahead = typeof pace === "number" && budget.pctUsed > pace + 8;
  const behind = typeof pace === "number" && budget.pctUsed < pace - 8;
  const periodLabel = budget.period === "weekly" ? "this week" : budget.period === "yearly" ? "this year" : "this month";
  const scope = [budget.groupName ?? "All groups", budget.category ? `${categoryGlyph(budget.category.icon)} ${budget.category.name}` : "Any category"];

  return (
    <Card className={cn("p-4", over && "border-coral/40")}>
      <div className="flex items-start gap-3">
        <ProgressRing value={budget.pctUsed} pace={pace} label={budget.name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate font-display text-lg leading-tight">{budget.name}</h3>
              <p className="truncate text-[0.6875rem] text-muted">{scope.join(" · ")}</p>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex size-7 items-center justify-center rounded-lg text-muted hover:bg-paper-deep hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30"
                aria-label={`Edit ${budget.name}`}
              >
                <Pencil className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex size-7 items-center justify-center rounded-lg text-muted hover:bg-coral-soft hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30"
                aria-label={`Delete ${budget.name}`}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5">
            <span className={cn("numeric text-[0.9375rem] font-medium", over ? "text-coral" : "text-ink")}>
              {money(budget.spentMinor, budget.currency)}
            </span>
            <span className="text-[0.75rem] text-muted">of {money(budget.amountMinor, budget.currency)}</span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {over ? (
              <Badge tone="coral">{money(Math.abs(budget.remainingMinor), budget.currency)} over</Badge>
            ) : (
              <Badge tone={ahead ? "amber" : "green"}>{money(budget.remainingMinor, budget.currency)} left</Badge>
            )}
            <span className="text-[0.6875rem] text-muted">
              {over ? "over budget" : ahead ? "ahead of pace" : behind ? "behind pace" : "on pace"} · {periodLabel}
              {typeof pace === "number" ? ` · ${Math.round(pace)}% elapsed` : ""}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}
