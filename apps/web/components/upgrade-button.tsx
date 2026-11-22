"use client";

import { useState } from "react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

export function UpgradeButton() {
  const [pending, setPending] = useState(false);
  return (
    <Button
      className="w-full"
      loading={pending}
      onClick={async () => {
        setPending(true);
        try {
          await apiClient("/me/plan", { method: "POST", body: { plan: "pro" } });
          toast.success("Pro unlocked. Every feature is on.");
          window.location.reload();
        } catch {
          toast.error("Could not change the plan");
        } finally {
          setPending(false);
        }
      }}
    >
      Activate Pro
    </Button>
  );
}
