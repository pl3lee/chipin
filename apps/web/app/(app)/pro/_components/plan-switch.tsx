"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";

/** Activation path is POST /api/me/plan — there is no payment provider in this build. */
export function PlanSwitch({ isPro, size = "lg" }: { isPro: boolean; size?: "sm" | "lg" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [downgradeOpen, setDowngradeOpen] = useState(false);

  async function setPlan(plan: "pro" | "free") {
    setPending(true);
    try {
      await apiClient("/me/plan", { method: "POST", body: { plan } });
      toast.success(plan === "pro" ? "Pro is active. Every feature is on." : "Back on the free plan");
      setDowngradeOpen(false);
      router.refresh();
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    } finally {
      setPending(false);
    }
  }

  if (isPro) {
    return (
      <>
        <Button variant="secondary" size={size === "lg" ? "md" : "sm"} onClick={() => setDowngradeOpen(true)} loading={pending} className="w-full">
          Switch back to Free
        </Button>
        <Dialog open={downgradeOpen} onOpenChange={setDowngradeOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Leave Pro?</DialogTitle>
              <DialogDescription>
                Your data stays. Charts, budgets, recurring schedules, exports and saved searches lock until you come back.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" size="sm" onClick={() => setDowngradeOpen(false)}>Stay on Pro</Button>
              <Button variant="danger" size="sm" loading={pending} onClick={() => setPlan("free")}>Downgrade</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <Button size={size} className="w-full" loading={pending} onClick={() => setPlan("pro")}>
      <Sparkles className="size-4" /> Activate Pro
    </Button>
  );
}
