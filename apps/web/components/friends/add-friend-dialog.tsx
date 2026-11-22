"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";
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
import { Field, Input, Label } from "@/components/ui/input";
import { ApiRequestError, apiClient } from "@/lib/api-client";

export function AddFriendDialog({ label = "Add friend" }: { label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      // One field, two handles: an address when they have one, a username in simple-auth deployments.
      const value = handle.trim();
      await apiClient("/friends", {
        method: "POST",
        body: value.includes("@") ? { email: value } : { username: value.toLowerCase() },
      });
      toast.success("Request sent. They'll see it in their friends list.");
      setOpen(false);
      setHandle("");
      router.refresh();
    } catch (err) {
      const message = err instanceof ApiRequestError ? err.message : "Could not send the request";
      setError(message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setError(null); }}>
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlus className="size-3.5" /> {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add a friend</DialogTitle>
          <DialogDescription>
            Send a request by email or username. ChipIn never shows your balance to anyone until you both accept.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Field>
            <Label htmlFor="friend-handle">Their email or username</Label>
            <Input
              id="friend-handle"
              name="handle"
              autoComplete="off"
              autoCapitalize="none"
              autoFocus
              required
              placeholder="friend@example.com or maya"
              value={handle}
              onChange={(event) => setHandle(event.target.value)}
            />
          </Field>
          {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
          <p className="text-[0.6875rem] text-muted">
            No account yet? Ask them to sign up first — usernames work in this preview build.
          </p>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={pending} disabled={!handle.trim()}>
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
