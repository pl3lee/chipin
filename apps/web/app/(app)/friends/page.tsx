import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { CircleDollarSign } from "lucide-react";

export const metadata = { title: "Friends" };

export default function FriendsPage() {
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="People" title="Friends" subtitle="Everyone you split with, and where you stand." />
      <EmptyState icon={<CircleDollarSign className="size-6" />} title="No friends yet" description="Friend requests, per-person balances and direct expenses land here." />
    </div>
  );
}
