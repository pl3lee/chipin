import { ListSkeleton } from "@/components/ledger/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function ExpensesLoading() {
  return (
    <div className="mx-auto max-w-4xl">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="mt-3 h-9 w-48" />
      <Skeleton className="mt-6 h-28 w-full rounded-2xl" />
      <div className="mt-4">
        <ListSkeleton rows={8} />
      </div>
    </div>
  );
}
