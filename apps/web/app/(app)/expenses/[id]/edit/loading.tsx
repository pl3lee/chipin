import { Skeleton } from "@/components/ui/skeleton";

export default function EditExpenseLoading() {
  return (
    <div className="mx-auto max-w-5xl">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="mt-3 h-9 w-56" />
      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="space-y-4">
          <Skeleton className="h-52 w-full rounded-[var(--radius-card)]" />
          <Skeleton className="h-40 w-full rounded-[var(--radius-card)]" />
          <Skeleton className="h-56 w-full rounded-[var(--radius-card)]" />
        </div>
        <Skeleton className="h-72 w-full rounded-[var(--radius-card)]" />
      </div>
    </div>
  );
}
