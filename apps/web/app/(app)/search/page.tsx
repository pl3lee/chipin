import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Search } from "lucide-react";

export const metadata = { title: "Search" };

export default function SearchPage() {
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Find it" title="Search" subtitle="Description, notes, category, amount and date range." />
      <EmptyState icon={<Search className="size-6" />} title="Search everything" description="Full-text search across expenses with saved filters." />
    </div>
  );
}
