import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function StatsSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {[0, 1, 2].map((index) => (
        <Card key={index} className="p-5">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="mt-4 h-9 w-36" />
          <Skeleton className="mt-3 h-2.5 w-28" />
        </Card>
      ))}
    </div>
  );
}

export function StripSkeleton() {
  return <Skeleton className="mt-6 h-24 w-full rounded-[var(--radius-card)]" />;
}

export function GroupCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {Array.from({ length: count }, (_, index) => (
        <Card key={index} className="p-5">
          <div className="flex items-center gap-3">
            <Skeleton className="size-11 rounded-2xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-2.5 w-20" />
            </div>
          </div>
          <Skeleton className="mt-5 h-2.5 w-24" />
          <Skeleton className="mt-3 h-6 w-32" />
        </Card>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 rounded-xl px-3 py-3">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-2.5 w-1/3" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
      <Card className="p-5">
        <Skeleton className="h-24 w-full" />
      </Card>
      <ListSkeleton rows={3} />
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-9 w-64" />
      <StatsSkeleton />
      <GroupCardsSkeleton />
    </div>
  );
}
