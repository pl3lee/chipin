import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { BarChart3 } from "lucide-react";

export const metadata = { title: "Insights" };

export default function InsightsPage() {
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Pro" title="Insights" subtitle="Where the money went, by category, group, month and person." />
      <EmptyState icon={<BarChart3 className="size-6" />} title="Charts land here" description="Category breakdown, monthly trend, top expenses, and budget pace." />
    </div>
  );
}
