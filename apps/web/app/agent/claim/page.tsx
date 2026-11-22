import { Suspense } from "react";
import { ClaimPanel } from "@/components/claim-panel";

export const metadata = { title: "Connect an agent" };

export default function AgentClaimPage() {
  return (
    <main className="grain flex min-h-dvh items-center justify-center px-4 py-12">
      <Suspense>
        <ClaimPanel />
      </Suspense>
    </main>
  );
}
