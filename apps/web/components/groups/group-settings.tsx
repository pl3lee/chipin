"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Archive, Check, Copy, Link2, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { GroupDetailDTO, GroupInviteDTO, GroupMemberDTO, SplitMethod, UpdateGroupInput } from "@chipin/contracts";
import { CURRENCIES } from "@chipin/domain";
import { ApiRequestError, apiClient, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ProRequiredNote } from "@/components/ledger/bits";
import { GROUP_EMOJI } from "@/components/groups/emoji";
import { cn } from "@/lib/utils";

const TYPES = [
  { value: "trip", label: "Trip" },
  { value: "house", label: "Household" },
  { value: "couple", label: "Couple" },
  { value: "other", label: "Other" },
] as const;

const SPLIT_METHODS: { value: SplitMethod; label: string }[] = [
  { value: "equal", label: "Equally" },
  { value: "shares", label: "By shares" },
  { value: "percent", label: "By percentage" },
  { value: "exact", label: "Exact amounts" },
  { value: "adjustment", label: "Adjustments" },
  { value: "itemized", label: "Itemized" },
];

export function GroupSettings({
  group,
  currentUserId,
  isPro,
}: {
  group: GroupDetailDTO;
  currentUserId: string;
  isPro: boolean;
}) {
  const router = useRouter();
  const myMember = group.members.find((member) => member.userId === currentUserId);
  const canManage = myMember?.role === "owner" || myMember?.role === "admin";
  const isOwner = myMember?.role === "owner";

  const [name, setName] = useState(group.name);
  const [emoji, setEmoji] = useState(group.emoji);
  const [type, setType] = useState(group.type);
  const [currency, setCurrency] = useState(group.currency);
  const [simplify, setSimplify] = useState(group.simplifyDebts);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>(group.defaultSplitMethod);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [proRequired, setProRequired] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [invite, setInvite] = useState<GroupInviteDTO | null>(null);
  const [invitePending, setInvitePending] = useState(false);
  const [copied, setCopied] = useState(false);

  const [members, setMembers] = useState<GroupMemberDTO[]>(group.members);
  const [memberPending, setMemberPending] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archivePending, setArchivePending] = useState(false);

  async function saveDetails(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setProRequired(false);
    setFieldErrors({});
    if (!name.trim()) {
      setFieldErrors({ name: "The group needs a name." });
      return;
    }
    const body: UpdateGroupInput = {
      name: name.trim(),
      emoji,
      type,
      currency,
      simplifyDebts: simplify,
      defaultSplitMethod: splitMethod,
    };
    setPending(true);
    try {
      await apiClient("/groups/" + group.id, { method: "PATCH", body });
      toast.success("Group updated");
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        if (caught.code === "pro_required") setProRequired(true);
        if (caught.payload?.error.fields) setFieldErrors(caught.payload.error.fields);
      }
      setFormError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function createInvite() {
    setInvitePending(true);
    try {
      const result = await apiClient<GroupInviteDTO>("/groups/" + group.id + "/invite-link", { method: "POST" });
      setInvite(result);
      toast.success("Invite link ready");
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setInvitePending(false);
    }
  }

  async function copyInvite() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(true);
      toast.success("Invite link copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy failed — select the link and copy it manually.");
    }
  }

  async function updateRole(member: GroupMemberDTO, role: GroupMemberDTO["role"]) {
    if (role === member.role) return;
    setMemberPending(member.memberId);
    try {
      await apiClient("/groups/" + group.id + "/members/" + member.memberId, { method: "PATCH", body: { role } });
      setMembers((current) => current.map((entry) => (entry.memberId === member.memberId ? { ...entry, role } : entry)));
      toast.success(member.name + " is now " + role);
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setMemberPending(null);
    }
  }

  async function removeMember(member: GroupMemberDTO) {
    setMemberPending(member.memberId);
    try {
      await apiClient("/groups/" + group.id + "/members/" + member.memberId, { method: "DELETE" });
      setMembers((current) => current.filter((entry) => entry.memberId !== member.memberId));
      setConfirmRemove(null);
      toast.success(member.name + " was removed");
      if (member.userId === currentUserId) {
        router.push("/groups");
      }
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setMemberPending(null);
    }
  }

  async function archiveGroup() {
    setArchivePending(true);
    try {
      await apiClient("/groups/" + group.id, { method: "DELETE" });
      toast.success("Group archived");
      router.push("/groups");
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setArchivePending(false);
    }
  }

  async function restoreGroup() {
    setArchivePending(true);
    try {
      await apiClient("/groups/" + group.id + "/restore", { method: "POST" });
      toast.success("Group restored");
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setArchivePending(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5 lg:col-span-2">
        <h2 className="font-display text-xl leading-tight">Group details</h2>
        <p className="mt-0.5 text-[0.8125rem] text-muted">Name, look, currency and how new expenses split by default.</p>
        <form onSubmit={saveDetails} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="settings-name">Name</Label>
              <Input
                id="settings-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                disabled={!canManage}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              {fieldErrors.name ? <p className="mt-1 text-[0.75rem] text-coral">{fieldErrors.name}</p> : null}
            </div>
            <div>
              <Label htmlFor="settings-type">Type</Label>
              <Select value={type} onValueChange={(value) => setType(value as GroupDetailDTO["type"])} disabled={!canManage}>
                <SelectTrigger id="settings-type">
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
            </div>
          </div>

          <fieldset disabled={!canManage}>
            <legend className="mb-1.5 block text-[0.8125rem] font-medium text-ink-soft">Emoji</legend>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
              {GROUP_EMOJI.map((option) => (
                <button
                  key={option.emoji}
                  type="button"
                  onClick={() => setEmoji(option.emoji)}
                  aria-label={option.label}
                  aria-pressed={emoji === option.emoji}
                  className={cn(
                    "grid h-9 place-items-center rounded-xl border text-base transition-colors disabled:opacity-50",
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
              <Label htmlFor="settings-currency">Currency</Label>
              <Select value={currency} onValueChange={setCurrency} disabled={!canManage}>
                <SelectTrigger id="settings-currency">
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
              {!isPro ? <p className="mt-1 text-[0.6875rem] text-muted">Changing currency on an existing group is a Pro feature.</p> : null}
            </div>
            <div>
              <Label htmlFor="settings-split">Default split</Label>
              <Select value={splitMethod} onValueChange={(value) => setSplitMethod(value as SplitMethod)} disabled={!canManage}>
                <SelectTrigger id="settings-split">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SPLIT_METHODS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-paper-deep/40 p-3">
            <div>
              <Label htmlFor="settings-simplify" className="mb-0">Simplify debts</Label>
              <p className="text-[0.75rem] text-muted">Show the fewest payments that settle the group.</p>
            </div>
            <Switch id="settings-simplify" aria-label="Simplify debts" checked={simplify} onCheckedChange={setSimplify} disabled={!canManage} />
          </div>

          {proRequired ? <ProRequiredNote message="Multi-currency groups are a Pro feature." /> : null}
          {formError && !proRequired ? (
            <p role="alert" className="rounded-lg bg-coral-soft px-3 py-2 text-[0.8125rem] text-coral">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[0.6875rem] text-muted">
              {canManage ? "Only owners and admins can change these details." : "Ask an owner or admin to change these details."}
            </p>
            <Button type="submit" loading={pending} disabled={!canManage}>
              Save changes
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-xl leading-tight">Invite people</h2>
        <p className="mt-0.5 text-[0.8125rem] text-muted">A link that lets anyone join this group.</p>
        <div className="mt-4 space-y-3">
          {invite ? (
            <>
              <div className="flex gap-2">
                <Input readOnly value={invite.url} aria-label="Invite link" className="text-[0.75rem]" onFocus={(event) => event.currentTarget.select()} />
                <Button type="button" variant="secondary" onClick={copyInvite} aria-label="Copy invite link">
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  <span className="sr-only sm:not-sr-only">{copied ? "Copied" : "Copy"}</span>
                </Button>
              </div>
              <p className="text-[0.6875rem] text-muted">Expires {formatDateTime(invite.expiresAt)}</p>
            </>
          ) : (
            <Button type="button" variant="secondary" loading={invitePending} onClick={createInvite} disabled={!canManage}>
              <Link2 className="size-4" /> Create invite link
            </Button>
          )}
          <p className="text-[0.6875rem] text-muted">
            Want a specific person? Add them to the ledger from the members list — they get a notification.
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xl leading-tight">Members</h2>
          <Badge tone="outline">{members.length}</Badge>
        </div>
        <ul className="mt-3 divide-y divide-line">
          {members.map((member) => (
            <li key={member.memberId} className="flex flex-wrap items-center gap-2 py-2.5">
              <Avatar name={member.name} color={member.avatarColor} src={member.avatarUrl} size={30} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.8125rem] font-medium">
                  {member.name}
                  {member.userId === currentUserId ? <span className="ml-1.5 text-[0.6875rem] font-normal text-muted">you</span> : null}
                </p>
                <p className="text-[0.6875rem] text-muted">{member.isGhost ? "Guest · not on ChipIn yet" : "ChipIn member"}</p>
              </div>
              {canManage && member.role !== "owner" ? (
                <Select
                  value={member.role}
                  onValueChange={(value) => updateRole(member, value as GroupMemberDTO["role"])}
                  disabled={memberPending === member.memberId}
                >
                  <SelectTrigger className="h-8 w-[6.6rem] text-[0.75rem]" aria-label={"Role for " + member.name}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="member">Member</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Badge tone={member.role === "owner" ? "green" : "neutral"}>{member.role}</Badge>
              )}
              {canManage && member.role !== "owner" ? (
                confirmRemove === member.memberId ? (
                  <span className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      loading={memberPending === member.memberId}
                      onClick={() => removeMember(member)}
                    >
                      Remove
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(null)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => setConfirmRemove(member.memberId)}
                    aria-label={"Remove " + member.name}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
        {!canManage ? (
          <p className="mt-3 text-[0.6875rem] text-muted">Only owners and admins can change roles or remove people.</p>
        ) : null}
      </Card>

      <Card className={cn("p-5 lg:col-span-2", group.archivedAt ? "" : "border-coral/25")}>
        <h2 className="font-display text-xl leading-tight">{group.archivedAt ? "Restore this group" : "Archive this group"}</h2>
        <p className="mt-0.5 max-w-2xl text-[0.8125rem] text-muted">
          {group.archivedAt
            ? "Bring it back to the group list with every expense and balance intact."
            : "Archiving hides the group from your list and settles nothing. You can restore it at any time."}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {group.archivedAt ? (
            <Button type="button" loading={archivePending} disabled={!canManage} onClick={restoreGroup}>
              <RotateCcw className="size-4" /> Restore group
            </Button>
          ) : confirmArchive ? (
            <>
              <Button type="button" variant="danger" loading={archivePending} onClick={archiveGroup}>
                Archive group
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmArchive(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button type="button" variant="secondary" disabled={!canManage} onClick={() => setConfirmArchive(true)}>
              <Archive className="size-4" /> Archive group
            </Button>
          )}
          {!canManage ? <span className="text-[0.6875rem] text-muted">Only owners and admins can archive.</span> : null}
        </div>
      </Card>

      <p className="text-[0.6875rem] text-muted lg:col-span-2">
        Looking for expense-level actions? Open an expense from the Expenses tab. Need a refund?
        <Link href={"/expenses/new?groupId=" + group.id} className="ml-1 text-green-deep underline underline-offset-2">
          Add an expense
        </Link>
        .
      </p>
    </div>
  );
}
