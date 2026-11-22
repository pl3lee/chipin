import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function RecurringLoading() {
  return (
    <div>
      <div className="mb-6 space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-3 w-80 max-w-full" />
      </div>
      <div className="space-y-3">
        {[0, 1, 2].map((index) => (
          <Card key={index} className="p-4">
            <div className="flex justify-between gap-4">
              <div className="space-y-2">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-5 w-20" />
            </div>
            <div className="mt-4 flex justify-between border-t border-line pt-3">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-8 w-28" />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
