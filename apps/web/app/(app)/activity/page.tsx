import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Activity } from "lucide-react";

export const metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Everything, in order" title="Activity" subtitle="Expenses, edits, comments, settlements and agent actions." />
      <EmptyState icon={<Activity className="size-6" />} title="Nothing has happened yet" description="The global activity feed renders here." />
    </div>
  );
}
