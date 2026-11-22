import { z } from "zod";

export const idSchema = z.string().uuid();
export type Id = string;

/** Minor units (cents). Always an integer. */
export const minorSchema = z.number().int().safe();
export const currencySchema = z.string().length(3).transform((v) => v.toUpperCase());
export const isoDateSchema = z.string().datetime({ offset: true });

export const paginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type Pagination = z.infer<typeof paginationSchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const ERROR_CODES = [
  "bad_request",
  "validation_error",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "pro_required",
  "rate_limited",
  "invalid_grant",
  "invalid_token",
  "expired_token",
  "authorization_pending",
  "slow_down",
  "interaction_required",
  "login_required",
  "server_error",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  error: {
    code: ErrorCode;
    message: string;
    fields?: Record<string, string>;
    /** Seconds to wait, for slow_down. */
    interval?: number;
    /** Absolute URL the agent/user must visit, for interaction_required. */
    verificationUri?: string;
    userCode?: string;
  };
}

export type ApiResult<T> = T | ApiError;

export interface UserSummary {
  id: string;
  name: string;
  email: string | null;
  avatarColor: string;
  avatarUrl: string | null;
}

export interface MemberRef {
  memberId: string;
  userId: string | null;
  name: string;
  avatarColor: string;
  avatarUrl: string | null;
  isGhost: boolean;
}
