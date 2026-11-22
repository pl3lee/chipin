import { GroupCardsSkeleton } from "@/components/ledger/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function GroupsLoading() {
  return (
    <div>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-9 w-40" />
      <Skeleton className="mt-2 h-3 w-72" />
      <div className="mt-8">
        <GroupCardsSkeleton count={6} />
      </div>
    </div>
  );
}
