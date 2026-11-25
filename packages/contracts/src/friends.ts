import { z } from "zod";
import type { UserSummary } from "./common";

export const addFriendSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().optional(),
    /** Username is the handle people share when they have no public email. */
    username: z.string().trim().min(1).max(32).optional(),
    userId: z.string().uuid().optional(),
  })
  .refine((v) => Boolean(v.email || v.username || v.userId), { message: "email, username or userId is required" });
export type AddFriendInput = z.infer<typeof addFriendSchema>;

export interface FriendDTO {
  user: UserSummary;
  balanceMinor: number;
  currency: string;
  since: string;
}

export interface FriendRequestDTO {
  id: string;
  from: UserSummary;
  to: UserSummary;
  status: "pending" | "accepted" | "declined" | "blocked";
  createdAt: string;
}

export interface FriendsResponse {
  friends: FriendDTO[];
  incoming: FriendRequestDTO[];
  outgoing: FriendRequestDTO[];
}
