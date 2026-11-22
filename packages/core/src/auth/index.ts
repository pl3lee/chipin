import type { UserDTO } from "@chipin/contracts";
import type { User } from "@chipin/db";

export * from "./context";
export * from "./types";

export function toUserSummary(user: Pick<User, "id" | "name" | "email" | "avatarColor" | "avatarUrl">) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl,
  };
}

export function toUserDTO(user: User): UserDTO {
  return {
    ...toUserSummary(user),
    email: user.email,
    username: user.username,
    emailVerified: Boolean(user.emailVerifiedAt),
    defaultCurrency: user.defaultCurrency,
    locale: user.locale,
    timezone: user.timezone,
    plan: user.plan,
    proSince: user.proSince?.toISOString() ?? null,
    simplifyDebts: user.simplifyDebts,
    defaultSplitMethod: user.defaultSplitMethod,
    notificationPrefs: (user.notificationPrefs ?? {}) as Record<string, boolean>,
    createdAt: user.createdAt.toISOString(),
  };
}
