import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Plus } from "lucide-react";

export const metadata = { title: "New expense" };

export default function NewExpensePage() {
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Ledger" title="New expense" subtitle="Who paid, who shared it, and how to split it." />
      <EmptyState icon={<Plus className="size-6" />} title="The expense editor lands here" description="Split modes: equal, shares, percent, exact, adjustment, itemized." />
    </div>
  );
}
