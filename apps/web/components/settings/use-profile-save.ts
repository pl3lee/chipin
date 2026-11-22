"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SessionResponse, UpdateProfileInput } from "@chipin/contracts";
import { toast } from "sonner";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";

/** Shared PATCH /api/me path: one loading flag, one error slot, one refresh policy. */
export function useProfileSave() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proNotice, setProNotice] = useState<string | null>(null);

  async function save(body: UpdateProfileInput, successMessage = "Saved"): Promise<SessionResponse | null> {
    setPending(true);
    setError(null);
    setProNotice(null);
    try {
      const session = await apiClient<SessionResponse>("/me", { method: "PATCH", body });
      toast.success(successMessage);
      router.refresh();
      return session;
    } catch (caught) {
      const detail = describeError(caught);
      if (detail.unauthorized) {
        redirectToLogin();
        return null;
      }
      if (detail.proRequired) setProNotice(detail.message);
      else {
        setError(detail.message);
        toast.error(detail.message);
      }
      return null;
    } finally {
      setPending(false);
    }
  }

  return { save, pending, error, proNotice, setError, setProNotice };
}
