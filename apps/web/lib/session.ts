import "server-only";
import type { SessionResponse } from "@chipin/contracts";
import { redirect } from "next/navigation";
import { apiFetch } from "./api";

export async function getSession(): Promise<SessionResponse | null> {
  try {
    return await apiFetch<SessionResponse>("/auth/me");
  } catch {
    return null;
  }
}

export async function requireSession(redirectTo = "/login"): Promise<SessionResponse> {
  const session = await getSession();
  if (!session) redirect(redirectTo);
  return session;
}
