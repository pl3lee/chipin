import Link from "next/link";
import { redirect } from "next/navigation";
import type { NotificationDTO } from "@chipin/contracts";
import { Bell } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { requireSession } from "@/lib/session";
import { NotificationsList } from "./_components/notifications-list";

export const metadata = { title: "Notifications" };

interface NotificationsResponse {
  items: NotificationDTO[];
  unreadCount: number;
}

export default async function NotificationsPage() {
  await requireSession();

  let data: NotificationsResponse = { items: [], unreadCount: 0 };
  let error: string | null = null;
  try {
    data = await apiFetch<NotificationsResponse>("/notifications");
  } catch (caught) {
    if (caught instanceof ApiRequestError && (caught.status === 401 || caught.code === "unauthorized")) redirect("/login");
    error = errorMessage(caught);
  }

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        subtitle="Settlements, new expenses, comments and reminders — the things that need a nudge, not a feed."
        actions={
          data.unreadCount > 0 ? <Badge tone="green">{data.unreadCount} unread</Badge> : <Badge tone="outline">All caught up</Badge>
        }
      />

      {error ? (
        <EmptyState
          icon={<Bell className="size-6" />}
          title="Notifications aren't available"
          description={error}
          action={
            <Link href="/settings" className="text-[0.8125rem] font-medium text-green hover:underline">
              Check notification settings
            </Link>
          }
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Bell className="size-6" />}
          title="Nothing waiting"
          description="When someone adds an expense, comments or settles up in a group you're in, it lands here."
          action={
            <Link href="/groups" className="text-[0.8125rem] font-medium text-green hover:underline">
              Go to your groups
            </Link>
          }
        />
      ) : (
        <NotificationsList initialItems={data.items} initialUnread={data.unreadCount} />
      )}
    </div>
  );
}
