"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FriendDTO, FriendRequestDTO } from "@chipin/contracts";
import { ArrowUpRight, Check, Clock, Search, UserMinus, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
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
import { AddFriendDialog } from "@/components/friends/add-friend-dialog";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { ApiRequestError, apiClient } from "@/lib/api-client";
import { formatDate, money, relativeTime, signedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

function balanceTone(amountMinor: number): { tone: "green" | "coral" | "neutral"; label: string } {
  if (amountMinor > 0) return { tone: "green", label: "owes you" };
  if (amountMinor < 0) return { tone: "coral", label: "you owe" };
  return { tone: "neutral", label: "settled up" };
}

export function FriendsView({
  friends,
  incoming,
  outgoing,
}: {
  friends: FriendDTO[];
  incoming: FriendRequestDTO[];
  outgoing: FriendRequestDTO[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<FriendDTO | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const sorted = [...friends].sort((a, b) => Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor));

  async function act(path: string, method: "POST" | "DELETE", key: string, success: string) {
    setBusy(key);
    try {
      await apiClient(path, { method });
      toast.success(success);
      router.refresh();
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    } finally {
      setBusy(null);
    }
  }

  async function removeFriend(friend: FriendDTO) {
    setBusy(`remove-${friend.user.id}`);
    setRemoveError(null);
    try {
      await apiClient(`/friends/${friend.user.id}`, { method: "DELETE" });
      toast.success(`${friend.user.name} removed`);
      setRemoving(null);
      router.refresh();
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      setRemoveError(
        error instanceof ApiRequestError && error.status === 409
          ? "You still share a balance. Settle up first, then remove them."
          : detail.message,
      );
    } finally {
      setBusy(null);
    }
  }

  if (friends.length === 0 && incoming.length === 0 && outgoing.length === 0) {
    return (
      <EmptyState
        icon={<Search className="size-6" />}
        title="No friends yet"
        description="Add someone by email. Once they accept, every shared expense and settle-up shows up here with a running balance."
        action={<AddFriendDialog />}
      />
    );
  }

  return (
    <div className="space-y-6">
      {incoming.length > 0 ? (
        <section aria-labelledby="incoming-heading">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="incoming-heading" className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
              Requests for you
            </h2>
            <Badge tone="amber">{incoming.length}</Badge>
          </div>
          <ul className="space-y-2">
            {incoming.map((request) => (
              <li key={request.id}>
                <Card className="flex flex-wrap items-center gap-3 border-l-2 border-l-amber p-3.5 sm:p-4">
                  <Avatar name={request.from.name} color={request.from.avatarColor} src={request.from.avatarUrl} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.875rem] font-medium">{request.from.name}</p>
                    <p className="truncate text-[0.75rem] text-muted">
                      {request.from.email ?? "ChipIn member"} · asked {relativeTime(request.createdAt)}
                    </p>
                  </div>
                  <div className="flex w-full items-center gap-2 sm:w-auto">
                    <Button
                      size="sm"
                      className="flex-1 sm:flex-none"
                      loading={busy === `accept-${request.id}`}
                      onClick={() => act(`/friends/requests/${request.id}/accept`, "POST", `accept-${request.id}`, `You and ${request.from.name} are connected`)}
                    >
                      <Check className="size-3.5" /> Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1 sm:flex-none"
                      loading={busy === `decline-${request.id}`}
                      onClick={() => act(`/friends/requests/${request.id}/decline`, "POST", `decline-${request.id}`, "Request declined")}
                    >
                      <X className="size-3.5" /> Decline
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {outgoing.length > 0 ? (
        <section aria-labelledby="outgoing-heading">
          <h2 id="outgoing-heading" className="mb-2 text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
            Waiting on them
          </h2>
          <ul className="space-y-2">
            {outgoing.map((request) => (
              <li key={request.id} className="flex items-center gap-3 rounded-xl border border-dashed border-line-strong/70 px-3.5 py-3">
                <Avatar name={request.to.name} color={request.to.avatarColor} src={request.to.avatarUrl} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.875rem]">{request.to.name}</p>
                  <p className="truncate text-[0.6875rem] text-muted">Request sent {relativeTime(request.createdAt)}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-[0.6875rem] text-muted">
                  <Clock className="size-3" /> pending
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="friends-heading">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="friends-heading" className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
            Friends
          </h2>
          <p className="text-[0.6875rem] text-muted">{sorted.length} connected</p>
        </div>

        {sorted.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong/70 p-6 text-center text-[0.8125rem] text-muted">
            No accepted friends yet — accept a request above to start splitting.
          </p>
        ) : (
          <Card className="divide-y divide-line overflow-hidden">
            {sorted.map((friend) => {
              const toned = balanceTone(friend.balanceMinor);
              return (
                <div key={friend.user.id} className="group flex flex-wrap items-center gap-3 p-3.5 sm:flex-nowrap sm:p-4">
                  <Avatar name={friend.user.name} color={friend.user.avatarColor} src={friend.user.avatarUrl} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9rem] font-medium">{friend.user.name}</p>
                    <p className="truncate text-[0.6875rem] text-muted">
                      {friend.user.email ?? "ChipIn member"} · friends since {formatDate(friend.since, { month: "short", year: "numeric" })}
                    </p>
                  </div>

                  <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
                    <div className="text-left sm:min-w-[7.5rem] sm:text-right">
                      <p
                        className={cn(
                          "numeric text-[0.9375rem] font-medium",
                          toned.tone === "green" && "text-green-deep",
                          toned.tone === "coral" && "text-coral",
                          toned.tone === "neutral" && "text-muted",
                        )}
                      >
                        {friend.balanceMinor === 0 ? money(0, friend.currency) : signedMoney(friend.balanceMinor, friend.currency)}
                      </p>
                      <p className="text-[0.625rem] uppercase tracking-[0.1em] text-muted">{toned.label}</p>
                    </div>

                    <div className="flex items-center gap-1">
                      <Link
                        href={`/search?friendId=${friend.user.id}`}
                        className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper-deep hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30"
                        aria-label={`See expenses with ${friend.user.name}`}
                        title="See expenses together"
                      >
                        <ArrowUpRight className="size-4" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => { setRemoving(friend); setRemoveError(null); }}
                        className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-coral-soft hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30"
                        aria-label={`Remove ${friend.user.name}`}
                        title="Remove friend"
                      >
                        <UserMinus className="size-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </section>

      <Dialog open={Boolean(removing)} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove {removing?.user.name}?</DialogTitle>
            <DialogDescription>
              You'll stop seeing each other's balances. Past expenses stay in their groups — nothing is deleted.
            </DialogDescription>
          </DialogHeader>
          {removeError ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{removeError}</p> : null}
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>
              Keep friend
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busy === `remove-${removing?.user.id}`}
              onClick={() => removing && removeFriend(removing)}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
