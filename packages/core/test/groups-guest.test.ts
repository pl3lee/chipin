import { describe, expect, it } from "vitest";
import { displayNameFor, isGhostMember, planMembershipReconciliation } from "../src/groups/guest";

const active = { id: "m1", userId: "u1", invitedEmail: null, leftAt: null };
const guestMatching = { id: "m2", userId: null, invitedEmail: "Maya@Example.com", leftAt: null };
const guestOther = { id: "m3", userId: null, invitedEmail: "sam@example.com", leftAt: null };
const guestNoEmail = { id: "m4", userId: null, invitedEmail: null, leftAt: null };
const leftMember = { id: "m5", userId: "u2", invitedEmail: null, leftAt: new Date("2026-01-01T00:00:00Z") };

describe("guest reconciliation", () => {
  it("hands the matching guest's history to the joining user", () => {
    const plan = planMembershipReconciliation([active, guestMatching, guestOther, guestNoEmail], {
      userId: "u1",
      email: "maya@example.com",
    });
    expect(plan).toEqual({
      existingMemberId: "m1",
      reactivateExisting: false,
      guestMemberIds: ["m2"],
    });
  });

  it("matches the invited email case- and whitespace-insensitively", () => {
    const plan = planMembershipReconciliation(
      [{ id: "g", userId: null, invitedEmail: "  MAYA@example.COM ", leftAt: null }],
      { userId: "u9", email: "maya@example.com" },
    );
    expect(plan.existingMemberId).toBeNull();
    expect(plan.guestMemberIds).toEqual(["g"]);
  });

  it("brings back a member who had left", () => {
    const plan = planMembershipReconciliation([leftMember], { userId: "u2", email: "sam@example.com" });
    expect(plan).toEqual({ existingMemberId: "m5", reactivateExisting: true, guestMemberIds: [] });
  });

  it("leaves unrelated guests alone", () => {
    const plan = planMembershipReconciliation([guestOther, guestNoEmail], {
      userId: "u7",
      email: "new@example.com",
    });
    expect(plan).toEqual({ existingMemberId: null, reactivateExisting: false, guestMemberIds: [] });
  });

  it("never rewrites a member who is already a user", () => {
    const plan = planMembershipReconciliation([active], { userId: "u1", email: "maya@example.com" });
    expect(plan.guestMemberIds).toEqual([]);
    expect(plan.reactivateExisting).toBe(false);
  });

  it("lists every guest row for the same email so all their history merges", () => {
    const plan = planMembershipReconciliation(
      [guestMatching, { ...guestMatching, id: "m2b" }, guestOther],
      { userId: "u3", email: "maya@example.com" },
    );
    expect(plan.guestMemberIds).toEqual(["m2", "m2b"]);
  });
});

describe("member presentation", () => {
  it("prefers the group display name, then the account, then the guest name", () => {
    expect(
      displayNameFor({ displayName: "Roomie", user: { name: "Maya Chen" }, guestName: "Guest", invitedEmail: null }),
    ).toBe("Roomie");
    expect(displayNameFor({ displayName: null, user: { name: "Maya Chen" }, guestName: "Guest", invitedEmail: null })).toBe(
      "Maya Chen",
    );
    expect(displayNameFor({ displayName: null, user: null, guestName: "Guest", invitedEmail: null })).toBe("Guest");
    expect(displayNameFor({ displayName: null, user: null, guestName: null, invitedEmail: "a@b.co" })).toBe("a@b.co");
    expect(displayNameFor({ displayName: " ", user: null, guestName: null, invitedEmail: null })).toBe("Guest");
  });

  it("knows who has no account yet", () => {
    expect(isGhostMember({ userId: null })).toBe(true);
    expect(isGhostMember({ userId: "u1" })).toBe(false);
  });
});
