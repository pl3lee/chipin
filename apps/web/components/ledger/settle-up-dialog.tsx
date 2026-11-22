"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { CreateSettlementInput } from "@chipin/contracts";
import { ApiRequestError, apiClient, errorMessage } from "@/lib/api-client";
import { inputToMinor, minorToInput, money } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProRequiredNote } from "@/components/ledger/bits";

export interface SettlePerson {
  memberId: string;
  name: string;
  avatarColor: string;
}

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank transfer" },
  { value: "venmo", label: "Venmo" },
  { value: "paypal", label: "PayPal" },
  { value: "wise", label: "Wise" },
  { value: "other", label: "Other" },
] as const;

type Method = (typeof METHODS)[number]["value"];

function todayInput(): string {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

export function SettleUpDialog({
  groupId,
  currency,
  people,
  defaultFromMemberId,
  defaultToMemberId,
  defaultAmountMinor,
  trigger,
  triggerLabel = "Settle",
  triggerAriaLabel,
  triggerVariant = "secondary",
  triggerSize = "sm",
  triggerClassName,
}: {
  groupId: string;
  currency: string;
  people: SettlePerson[];
  defaultFromMemberId?: string;
  defaultToMemberId?: string;
  defaultAmountMinor?: number;
  trigger?: React.ReactNode;
  triggerLabel?: string;
  triggerAriaLabel?: string;
  triggerVariant?: ButtonProps["variant"];
  triggerSize?: ButtonProps["size"];
  triggerClassName?: string;
}) {
  const router = useRouter();
  const fallbackFrom = defaultFromMemberId ?? people[0]?.memberId ?? "";
  const fallbackTo = defaultToMemberId ?? people.find((person) => person.memberId !== fallbackFrom)?.memberId ?? "";
  const [open, setOpen] = useState(false);
  const [fromMemberId, setFromMemberId] = useState(fallbackFrom);
  const [toMemberId, setToMemberId] = useState(fallbackTo);
  const [amount, setAmount] = useState(defaultAmountMinor && defaultAmountMinor > 0 ? minorToInput(defaultAmountMinor, currency) : "");
  const [date, setDate] = useState(todayInput());
  const [method, setMethod] = useState<Method>("cash");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proRequired, setProRequired] = useState(false);

  if (people.length === 0) return null;

  function reset() {
    setFromMemberId(fallbackFrom);
    setToMemberId(fallbackTo);
    setAmount(defaultAmountMinor && defaultAmountMinor > 0 ? minorToInput(defaultAmountMinor, currency) : "");
    setDate(todayInput());
    setMethod("cash");
    setNote("");
    setError(null);
    setProRequired(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (fromMemberId === toMemberId) {
      setError("Pick two different people.");
      return;
    }
    const amountMinor = inputToMinor(amount, currency);
    if (amountMinor === null || amountMinor <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    const body: CreateSettlementInput = {
      groupId,
      fromMemberId,
      toMemberId,
      amountMinor,
      currency,
      method,
      note: note.trim() === "" ? null : note.trim(),
      settledAt: new Date(date + "T12:00:00").toISOString(),
    };
    setPending(true);
    try {
      await apiClient("/settlements", { method: "POST", body });
      toast.success("Settlement recorded · " + money(amountMinor, currency));
      setOpen(false);
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === "pro_required") {
        setProRequired(true);
      } else if (caught instanceof ApiRequestError && caught.payload?.error.fields) {
        setError(Object.values(caught.payload.error.fields)[0] ?? caught.message);
      } else {
        setError(errorMessage(caught));
      }
    } finally {
      setPending(false);
    }
  }

  const toOptions = people.filter((person) => person.memberId !== fromMemberId);
  const fromPerson = people.find((person) => person.memberId === fromMemberId);
  const toPerson = people.find((person) => person.memberId === toMemberId);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) reset();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant={triggerVariant} size={triggerSize} className={triggerClassName} aria-label={triggerAriaLabel ?? triggerLabel}>
            {triggerLabel}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Settle up</DialogTitle>
          <DialogDescription>
            {fromPerson && toPerson
              ? fromPerson.name + " pays " + toPerson.name + " · " + currency
              : "Record a payment between two people."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="settle-from">From</Label>
              <Select
                value={fromMemberId}
                onValueChange={(value) => {
                  setFromMemberId(value);
                  if (value === toMemberId) {
                    setToMemberId(people.find((person) => person.memberId !== value)?.memberId ?? "");
                  }
                }}
              >
                <SelectTrigger id="settle-from" aria-label="Who is paying">
                  <SelectValue placeholder="Choose a person" />
                </SelectTrigger>
                <SelectContent>
                  {people.map((person) => (
                    <SelectItem key={person.memberId} value={person.memberId}>
                      {person.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="settle-to">To</Label>
              <Select value={toMemberId} onValueChange={setToMemberId}>
                <SelectTrigger id="settle-to" aria-label="Who is receiving">
                  <SelectValue placeholder="Choose a person" />
                </SelectTrigger>
                <SelectContent>
                  {toOptions.map((person) => (
                    <SelectItem key={person.memberId} value={person.memberId}>
                      {person.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="settle-amount">Amount ({currency})</Label>
              <Input
                id="settle-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                className="numeric"
                required
              />
            </div>
            <div>
              <Label htmlFor="settle-date">Date</Label>
              <Input id="settle-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </div>
          </div>

          <div>
            <Label htmlFor="settle-method">Method</Label>
            <Select value={method} onValueChange={(value) => setMethod(value as Method)}>
              <SelectTrigger id="settle-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METHODS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="settle-note">Note (optional)</Label>
            <Textarea id="settle-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={2} placeholder="Dinner, rent, the taxi…" />
          </div>

          {fromPerson && toPerson ? (
            <div className="flex items-center gap-2 rounded-xl bg-paper-deep/60 px-3 py-2 text-[0.8125rem]">
              <Avatar name={fromPerson.name} color={fromPerson.avatarColor} size={24} />
              <span className="font-medium">{fromPerson.name}</span>
              <span className="text-muted">pays</span>
              <Avatar name={toPerson.name} color={toPerson.avatarColor} size={24} />
              <span className="font-medium">{toPerson.name}</span>
            </div>
          ) : null}

          {proRequired ? <ProRequiredNote message="Settling up is included on both plans — try again, or check your plan." /> : null}
          {error ? (
            <p role="alert" className="rounded-lg bg-coral-soft px-3 py-2 text-[0.8125rem] text-coral">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Record payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
