"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function ExpenseActions({
  expenseId,
  deleted,
  backHref,
}: {
  expenseId: string;
  deleted: boolean;
  backHref: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function remove() {
    setPending(true);
    try {
      await apiClient("/expenses/" + expenseId, { method: "DELETE" });
      toast.success("Expense deleted");
      setOpen(false);
      router.push(backHref);
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function restore() {
    setPending(true);
    try {
      await apiClient("/expenses/" + expenseId, { method: "PATCH", body: { restore: true } });
      toast.success("Expense restored");
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {deleted ? (
        <Button variant="secondary" loading={pending} onClick={restore}>
          <RotateCcw className="size-4" /> Restore
        </Button>
      ) : (
        <>
          <Button variant="secondary" asChild>
            <Link href={"/expenses/" + expenseId + "/edit"}>
              <Pencil className="size-4" /> Edit
            </Link>
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="ghost" aria-label="Delete expense">
                <Trash2 className="size-4" />
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Delete this expense?</DialogTitle>
                <DialogDescription>
                  It disappears from balances and lists, but stays in the revision history and can be restored.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="button" variant="danger" loading={pending} onClick={remove}>
                  Delete expense
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
