import { redirect } from "next/navigation";
import type { ActivityEventDTO, Page } from "@chipin/contracts";
import { PageHeader } from "@/components/page-header";
import { ActivityFeed } from "./_components/activity-feed";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Activity" };

export default async function ActivityPage() {
  await requireSession();

  let items: ActivityEventDTO[] = [];
  let nextCursor: string | null = null;
  let error: string | null = null;

  try {
    const page = await apiFetch<Page<ActivityEventDTO>>("/activity", { query: { limit: 25 } });
    items = page.items;
    nextCursor = page.nextCursor;
  } catch (caught) {
    if (caught instanceof ApiRequestError && (caught.status === 401 || caught.code === "unauthorized")) redirect("/login");
    error = errorMessage(caught);
  }

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Everything, in order"
        title="Activity"
        subtitle="Expenses, edits, comments, settlements, new members and agent actions across every group you're in."
      />
      <ActivityFeed initialItems={items} initialCursor={nextCursor} initialError={error} />
    </div>
  );
}
