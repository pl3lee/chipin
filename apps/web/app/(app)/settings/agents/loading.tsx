import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function AgentSettingsLoading() {
  return (
    <div>
      <Skeleton className="mb-3 h-3 w-20" />
      <div className="mb-6 space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-3 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-4 h-16 w-full" />
          <Skeleton className="mt-2 h-16 w-full" />
        </Card>
        <Card className="p-5">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="mt-3 h-16 w-full" />
        </Card>
      </div>
    </div>
  );
}
