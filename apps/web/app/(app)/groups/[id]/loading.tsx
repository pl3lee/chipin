import { DetailSkeleton } from "@/components/ledger/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function GroupLoading() {
  return (
    <div>
      <Skeleton className="h-3 w-28" />
      <Skeleton className="mt-2 h-9 w-64" />
      <Skeleton className="mt-4 h-14 w-full rounded-2xl" />
      <div className="mt-6">
        <DetailSkeleton />
      </div>
    </div>
  );
}
