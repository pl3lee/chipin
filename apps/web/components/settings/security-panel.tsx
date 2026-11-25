"use client";

import { useState } from "react";
import { AlertTriangle, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, Label } from "@/components/ui/input";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { ApiRequestError, apiClient } from "@/lib/api-client";

export function SecurityPanel() {
  const [otherSessionsOpen, setOtherSessionsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  async function revokeOthers() {
    setOtherSessionsOpen(false);
    try {
      const result = await apiClient<{ ok: boolean; otherSessionsRevoked: number }>("/auth/revoke-sessions", { method: "POST" });
      toast.success(
        result.otherSessionsRevoked === 0
          ? "No other sessions were open."
          : `Signed out ${result.otherSessionsRevoked} other session${result.otherSessionsRevoked === 1 ? "" : "s"}.`,
      );
    } catch (caught) {
      const detail = describeError(caught);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    }
  }

  async function signOutHere() {
    await apiClient("/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.assign("/");
  }

  async function deleteAccount() {
    setDeleteError(null);
    setDeletePending(true);
    try {
      await apiClient("/me", { method: "DELETE" });
      toast.success("Account deleted");
      window.location.assign("/");
    } catch (caught) {
      const detail = describeError(caught);
      if (detail.unauthorized) return redirectToLogin();
      // DELETE /api/me is not part of the current API surface — surface that honestly instead of faking success.
      setDeleteError(
        caught instanceof ApiRequestError && (caught.status === 404 || caught.status === 405)
          ? "Account deletion isn't wired to the API yet. Nothing was deleted — ask support to close the account."
          : detail.message,
      );
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-green" />
          <h2 className="text-[0.95rem] font-semibold">Sign-in</h2>
        </div>
        <p className="mt-1 text-[0.75rem] text-muted">
          This account signs in with Google. There is no password to change.
        </p>
      </Card>

      <Card className="p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-green" />
          <h2 className="text-[0.95rem] font-semibold">Sessions</h2>
        </div>
        <p className="mt-1 text-[0.75rem] text-muted">This device is signed in. Sessions elsewhere can be closed from here.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setOtherSessionsOpen(true)}>
            Sign out other sessions
          </Button>
          <Button variant="ghost" size="sm" onClick={signOutHere}>
            <LogOut className="size-3.5" /> Sign out here
          </Button>
        </div>
      </Card>

      <Card className="border-coral/30 p-5">
        <div className="flex items-center gap-2 text-coral">
          <AlertTriangle className="size-4" />
          <h2 className="text-[0.95rem] font-semibold">Delete account</h2>
        </div>
        <p className="mt-1 text-[0.75rem] text-muted">
          Erases your profile and sign-in. Expense history stays in groups where other people still need it.
        </p>
        <Button variant="danger" size="sm" className="mt-3" onClick={() => setDeleteOpen(true)}>
          Delete my account
        </Button>
      </Card>

      <Dialog open={otherSessionsOpen} onOpenChange={setOtherSessionsOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Session control</DialogTitle>
            <DialogDescription>
              Close every other browser signed in to this account. This device stays signed in.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setOtherSessionsOpen(false)}>Cancel</Button>
            <Button variant="secondary" size="sm" onClick={revokeOthers}>
              Sign out other sessions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={(open) => { setDeleteOpen(open); if (!open) { setDeletePhrase(""); setDeleteError(null); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              Type <span className="font-semibold text-ink">delete my account</span> to confirm. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <Label htmlFor="delete-phrase">Confirmation</Label>
            <Input
              id="delete-phrase"
              value={deletePhrase}
              onChange={(event) => setDeletePhrase(event.target.value)}
              placeholder="delete my account"
              autoComplete="off"
            />
          </Field>
          {deleteError ? <p className="mt-3 rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{deleteError}</p> : null}
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(false)}>Keep account</Button>
            <Button
              variant="danger"
              size="sm"
              disabled={deletePhrase.trim().toLowerCase() !== "delete my account"}
              loading={deletePending}
              onClick={deleteAccount}
            >
              Delete account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
