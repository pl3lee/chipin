"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { NotificationDTO } from "@chipin/contracts";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateTime, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = {
  expense_added: "New expense",
  expense_edited: "Edit",
  expense_deleted: "Deleted",
  comment: "Comment",
  settlement: "Settlement",
  group_invite: "Invite",
  weekly_digest: "Digest",
  reminder: "Reminder",
};

function hrefFor(notification: NotificationDTO): string | null {
  const data = notification.data ?? {};
  const expenseId = typeof data.expenseId === "string" ? data.expenseId : null;
  const groupId = typeof data.groupId === "string" ? data.groupId : null;
  if (expenseId) return "/expenses/" + expenseId;
  if (groupId) return "/groups/" + groupId;
  return null;
}

export function NotificationsList({
  initialItems,
  initialUnread,
}: {
  initialItems: NotificationDTO[];
  initialUnread: number;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [unread, setUnread] = useState(initialUnread);
  const [pending, setPending] = useState(false);

  async function markAllRead() {
    setPending(true);
    try {
      const response = await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error("Could not mark notifications read");
      const now = new Date().toISOString();
      setItems((current) => current.map((item) => (item.readAt ? item : { ...item, readAt: now })));
      setUnread(0);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[0.6875rem] uppercase tracking-[0.12em] text-muted">
          {items.length} {items.length === 1 ? "notification" : "notifications"}
        </p>
        {unread > 0 ? (
          <Button variant="secondary" size="sm" onClick={markAllRead} loading={pending}>
            <CheckCheck className="size-3.5" /> Mark all read
          </Button>
        ) : null}
      </div>

      <Card className="divide-y divide-line overflow-hidden">
        {items.map((item) => {
          const href = hrefFor(item);
          const unreadRow = !item.readAt;
          const content = (
            <div className={cn("flex gap-3 px-4 py-3.5", unreadRow && "bg-green-soft/25")}>
              <span
                className={cn("mt-0.5 shrink-0", unreadRow ? "text-green" : "text-line-strong")}
                aria-hidden="true"
              >
                {unreadRow ? "●" : "○"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <p className={cn("text-[0.875rem]", unreadRow ? "font-medium text-ink" : "text-ink-soft")}>{item.title}</p>
                  <span className="text-[0.625rem] uppercase tracking-[0.1em] text-muted">
                    {TYPE_LABEL[item.type] ?? item.type.replace(/_/g, " ")}
                  </span>
                </div>
                {item.body ? <p className="mt-0.5 text-[0.8125rem] text-ink-soft/85">{item.body}</p> : null}
                <p className="mt-1 text-[0.6875rem] text-muted" title={formatDateTime(item.createdAt)}>
                  {relativeTime(item.createdAt)}
                </p>
              </div>
            </div>
          );

          return href ? (
            <Link
              key={item.id}
              href={href}
              className="block transition-colors hover:bg-paper-deep/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/30"
              onClick={() => {
                if (!item.readAt) {
                  void fetch("/api/notifications/read", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ ids: [item.id] }),
                  });
                }
              }}
            >
              {content}
            </Link>
          ) : (
            <div key={item.id}>{content}</div>
          );
        })}
      </Card>
    </div>
  );
}
