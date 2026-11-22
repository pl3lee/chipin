import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Users } from "lucide-react";

export const metadata = { title: "Groups" };

export default function GroupsPage() {
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Shared ledgers" title="Groups" subtitle="Trips, households, couples, and everything with a shared wallet." />
      <EmptyState icon={<Users className="size-6" />} title="No groups yet" description="The group list, creation dialog, and invite flow land here." />
    </div>
  );
}
