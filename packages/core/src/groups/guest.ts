/**
 * Guest reconciliation. A guest member carries the history of someone who had no account
 * yet; when that person signs up (or joins through an invite) their member row inherits the
 * guest's expenses and settlements instead of losing them. Pure planning, repo applies it.
 */

export interface MembershipCandidate {
  id: string;
  userId: string | null;
  invitedEmail: string | null;
  leftAt: Date | null;
}

export interface ReconciliationPlan {
  /** The member row already belonging to this user, if any. */
  existingMemberId: string | null;
  /** True when that row had left and must be brought back. */
  reactivateExisting: boolean;
  /** Guest rows with a matching invited email, whose history moves to the user. */
  guestMemberIds: string[];
}

export function planMembershipReconciliation(
  members: readonly MembershipCandidate[],
  input: { userId: string; email: string },
): ReconciliationPlan {
  const email = input.email.trim().toLowerCase();
  const existing = members.find((member) => member.userId === input.userId) ?? null;
  const guestMemberIds = members
    .filter((member) => member.userId === null && member.id !== existing?.id)
    .filter((member) => member.invitedEmail !== null && member.invitedEmail.trim().toLowerCase() === email)
    .map((member) => member.id);

  return {
    existingMemberId: existing?.id ?? null,
    reactivateExisting: Boolean(existing && existing.leftAt !== null),
    guestMemberIds,
  };
}

/** Guests that still have no account, used to decide whether an invite email is needed. */
export function isGhostMember(member: { userId: string | null }): boolean {
  return member.userId === null;
}

export function displayNameFor(input: {
  displayName: string | null;
  guestName: string | null;
  invitedEmail: string | null;
  user: { name: string } | null;
}): string {
  return (
    input.displayName?.trim() ||
    input.user?.name?.trim() ||
    input.guestName?.trim() ||
    input.invitedEmail?.trim() ||
    "Guest"
  );
}
