"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import type { CreateGroupInput, GroupSummaryDTO } from "@chipin/contracts";
import { CURRENCIES } from "@chipin/domain";
import { ApiRequestError, apiClient, errorMessage } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ProRequiredNote } from "@/components/ledger/bits";
import { GROUP_EMOJI } from "@/components/groups/emoji";
import { cn } from "@/lib/utils";

const TYPES = [
  { value: "trip", label: "Trip", hint: "A holiday or weekend away." },
  { value: "house", label: "Household", hint: "Rent, bills, groceries." },
  { value: "couple", label: "Couple", hint: "Two people, shared life." },
  { value: "other", label: "Other", hint: "Anything else with a shared wallet." },
] as const;

type GroupType = (typeof TYPES)[number]["value"];

export function NewGroupDialog({
  trigger,
  defaultCurrency = "USD",
}: {
  trigger?: React.ReactNode;
  defaultCurrency?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏝️");
  const [type, setType] = useState<GroupType>("trip");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [simplify, setSimplify] = useState(true);
  const [emailDraft, setEmailDraft] = useState("");
  const [emails, setEmails] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [proRequired, setProRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function addEmail(raw: string) {
    const value = raw.trim().toLowerCase().replace(/,$/, "");
    if (!value) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setFieldErrors((current) => ({ ...current, memberEmails: "That email does not look right." }));
      return;
    }
    setEmails((current) => (current.includes(value) ? current : [...current, value]));
    setEmailDraft("");
    setFieldErrors((current) => {
      const next = { ...current };
      delete next.memberEmails;
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setProRequired(false);
    setFieldErrors({});
    if (!name.trim()) {
      setFieldErrors({ name: "Give the group a name." });
      return;
    }
    const body: CreateGroupInput = {
      name: name.trim(),
      emoji,
      type,
      currency,
      simplifyDebts: simplify,
      ...(emails.length > 0 ? { memberEmails: emails } : {}),
    };
    setPending(true);
    try {
      const group = await apiClient<GroupSummaryDTO>("/groups", { method: "POST", body });
      toast.success("Group created");
      setOpen(false);
      setName("");
      setEmails([]);
      router.push("/groups/" + group.id);
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        if (caught.code === "pro_required") setProRequired(true);
        if (caught.payload?.error.fields) setFieldErrors(caught.payload.error.fields);
      }
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(null);
          setProRequired(false);
          setFieldErrors({});
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus className="size-4" /> New group
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>A shared ledger for a trip, a home, or the people you split with.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="group-name">Group name</Label>
            <Input
              id="group-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Lisbon, September"
              maxLength={120}
              aria-invalid={Boolean(fieldErrors.name)}
              required
            />
            {fieldErrors.name ? <p className="mt-1 text-[0.75rem] text-coral">{fieldErrors.name}</p> : null}
          </div>

          <fieldset>
            <legend className="mb-1.5 block text-[0.8125rem] font-medium text-ink-soft">Emoji</legend>
            <div className="grid grid-cols-6 gap-1.5">
              {GROUP_EMOJI.map((option) => (
                <button
                  key={option.emoji}
                  type="button"
                  onClick={() => setEmoji(option.emoji)}
                  aria-label={option.label}
                  aria-pressed={emoji === option.emoji}
                  className={cn(
                    "grid h-10 place-items-center rounded-xl border text-lg transition-colors",
                    emoji === option.emoji ? "border-green bg-green-soft" : "border-line bg-card hover:bg-paper-deep",
                  )}
                >
                  <span aria-hidden="true">{option.emoji}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="group-type">Type</Label>
              <Select value={type} onValueChange={(value) => setType(value as GroupType)}>
                <SelectTrigger id="group-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[0.6875rem] text-muted">{TYPES.find((option) => option.value === type)?.hint}</p>
            </div>
            <div>
              <Label htmlFor="group-currency">Currency</Label>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger id="group-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((option) => (
                    <SelectItem key={option.code} value={option.code}>
                      {option.code} · {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-paper-deep/40 p-3">
            <div>
              <Label htmlFor="group-simplify" className="mb-0">Simplify debts</Label>
              <p className="text-[0.75rem] text-muted">Show the fewest payments needed to settle everyone.</p>
            </div>
            <Switch id="group-simplify" aria-label="Simplify debts" checked={simplify} onCheckedChange={setSimplify} />
          </div>

          <div>
            <Label htmlFor="group-invite">Invite by email (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="group-invite"
                type="email"
                value={emailDraft}
                onChange={(event) => setEmailDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === ",") {
                    event.preventDefault();
                    addEmail(emailDraft);
                  }
                }}
                placeholder="friend@example.com"
                aria-describedby="group-invite-hint"
              />
              <Button type="button" variant="secondary" onClick={() => addEmail(emailDraft)}>
                Add
              </Button>
            </div>
            <p id="group-invite-hint" className="mt-1 text-[0.6875rem] text-muted">
              Press Enter to add someone. They join the ledger as soon as they sign up.
            </p>
            {fieldErrors.memberEmails ? <p className="mt-1 text-[0.75rem] text-coral">{fieldErrors.memberEmails}</p> : null}
            {emails.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Invited people">
                {emails.map((email) => (
                  <li key={email}>
                    <Badge tone="green" className="gap-1 pr-1 normal-case tracking-normal">
                      {email}
                      <button
                        type="button"
                        onClick={() => setEmails((current) => current.filter((item) => item !== email))}
                        aria-label={"Remove " + email}
                        className="rounded-full p-0.5 hover:bg-green/20"
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {proRequired ? <ProRequiredNote message="Free accounts keep up to five groups. Pro removes the limit." /> : null}
          {error && !proRequired ? (
            <p role="alert" className="rounded-lg bg-coral-soft px-3 py-2 text-[0.8125rem] text-coral">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Create group
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
