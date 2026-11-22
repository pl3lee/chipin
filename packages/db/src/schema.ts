import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ enums */

export const groupTypeEnum = pgEnum("group_type", ["trip", "house", "couple", "other"]);
export const memberRoleEnum = pgEnum("member_role", ["owner", "admin", "member"]);
export const splitMethodEnum = pgEnum("split_method", [
  "equal",
  "shares",
  "percent",
  "exact",
  "adjustment",
  "itemized",
]);
export const settlementMethodEnum = pgEnum("settlement_method", [
  "cash",
  "bank",
  "venmo",
  "paypal",
  "wise",
  "other",
]);
export const planEnum = pgEnum("plan", ["free", "pro"]);
export const friendStatusEnum = pgEnum("friend_status", ["pending", "accepted", "declined", "blocked"]);
export const tokenPurposeEnum = pgEnum("token_purpose", ["verify_email", "reset_password"]);
export const recurrenceFrequencyEnum = pgEnum("recurrence_frequency", ["daily", "weekly", "monthly", "yearly"]);
export const budgetPeriodEnum = pgEnum("budget_period", ["weekly", "monthly", "yearly"]);
export const agentTypeEnum = pgEnum("agent_registration_type", ["anonymous", "service_auth", "identity_assertion"]);
export const agentStatusEnum = pgEnum("agent_registration_status", ["pending_claim", "active", "revoked", "expired"]);
export const claimStatusEnum = pgEnum("agent_claim_status", ["pending", "completed", "expired", "cancelled"]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => bigint(name, { mode: "number" });
const rate = (name: string) => numeric(name, { precision: 18, scale: 8 });

/* ------------------------------------------------------------------ users */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * Login handle. Lowercase, 3-30 chars of [a-z0-9_-], unique via lower(username).
     * Nullable only for rows created before usernames existed; the 0001 migration backfills them.
     */
    username: text("username"),
    /** Null for accounts created through simple (username-only) auth. */
    email: text("email"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    name: text("name").notNull(),
    passwordHash: text("password_hash"),
    /** Google account subject (sub) for OAuth sign-in. */
    googleSub: text("google_sub"),
    avatarColor: text("avatar_color").notNull().default("#1f7a5a"),
    avatarUrl: text("avatar_url"),
    defaultCurrency: text("default_currency").notNull().default("USD"),
    locale: text("locale").notNull().default("en-US"),
    timezone: text("timezone").notNull().default("UTC"),
    plan: planEnum("plan").notNull().default("free"),
    proSince: timestamp("pro_since", { withTimezone: true }),
    simplifyDebts: boolean("simplify_debts").notNull().default(true),
    defaultSplitMethod: splitMethodEnum("default_split_method").notNull().default("equal"),
    notificationPrefs: jsonb("notification_prefs")
      .$type<{
        expenseAdded?: boolean;
        expenseEdited?: boolean;
        expenseDeleted?: boolean;
        comments?: boolean;
        settlement?: boolean;
        groupInvite?: boolean;
        weeklyDigest?: boolean;
        reminders?: boolean;
      }>()
      .notNull()
      .default({}),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_username_key").on(sql`lower(${t.username})`),
    uniqueIndex("users_email_key").on(sql`lower(${t.email})`),
    uniqueIndex("users_google_sub_key").on(t.googleSub),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sessions_token_hash_key").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** Short-lived state for OAuth redirects (CSRF protection + post-login destination). */
export const oauthStates = pgTable(
  "oauth_states",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stateHash: text("state_hash").notNull(),
    provider: text("provider").notNull().default("google"),
    redirectTo: text("redirect_to"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("oauth_states_hash_key").on(t.stateHash)],
);

export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: tokenPurposeEnum("purpose").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("email_tokens_hash_key").on(t.tokenHash), index("email_tokens_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ friends */

export const friendships = pgTable(
  "friendships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: friendStatusEnum("status").notNull().default("pending"),
    createdAt: createdAt(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("friendships_pair_key").on(t.requesterId, t.addresseeId),
    index("friendships_addressee_idx").on(t.addresseeId, t.status),
  ],
);

/* ------------------------------------------------------------------ groups */

export const groups = pgTable(
  "groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    emoji: text("emoji").notNull().default("🧾"),
    coverColor: text("cover_color").notNull().default("#1f7a5a"),
    type: groupTypeEnum("type").notNull().default("other"),
    currency: text("currency").notNull().default("USD"),
    simplifyDebts: boolean("simplify_debts").notNull().default(true),
    defaultSplitMethod: splitMethodEnum("default_split_method").notNull().default("equal"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    inviteToken: text("invite_token"),
    inviteTokenExpiresAt: timestamp("invite_token_expires_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("groups_archived_idx").on(t.archivedAt), uniqueIndex("groups_invite_token_key").on(t.inviteToken)],
);

export const groupMembers = pgTable(
  "group_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    invitedEmail: text("invited_email"),
    role: memberRoleEnum("role").notNull().default("member"),
    displayName: text("display_name"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("group_members_unique_user").on(t.groupId, t.userId),
    index("group_members_group_idx").on(t.groupId),
    index("group_members_user_idx").on(t.userId),
  ],
);

export const groupInvites = pgTable(
  "group_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    email: text("email"),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    tokenHash: text("token_hash").notNull(),
    role: memberRoleEnum("role").notNull().default("member"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("group_invites_hash_key").on(t.tokenHash), index("group_invites_group_idx").on(t.groupId)],
);

/* ------------------------------------------------------------------ categories */

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: text("icon").notNull().default("receipt"),
    color: text("color").notNull().default("#1f7a5a"),
    isSystem: boolean("is_system").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("categories_owner_idx").on(t.ownerId), uniqueIndex("categories_owner_name_key").on(t.ownerId, t.name)],
);

/* ------------------------------------------------------------------ expenses */

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    amountMinor: money("amount_minor").notNull(),
    currency: text("currency").notNull().default("USD"),
    fxRate: rate("fx_rate").notNull().default("1"),
    /** amount_minor converted into the group/owner currency, used for roll-ups */
    baseAmountMinor: money("base_amount_minor").notNull(),
    baseCurrency: text("base_currency").notNull().default("USD"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    spentAt: timestamp("spent_at", { withTimezone: true }).notNull().defaultNow(),
    notes: text("notes"),
    reimbursable: boolean("reimbursable").notNull().default(false),
    splitMethod: splitMethodEnum("split_method").notNull().default("equal"),
    receiptAttachmentId: uuid("receipt_attachment_id"),
    recurringId: uuid("recurring_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("expenses_group_date_idx").on(t.groupId, t.spentAt),
    index("expenses_created_by_idx").on(t.createdBy),
    index("expenses_deleted_idx").on(t.deletedAt),
    index("expenses_search_idx").using("gin", sql`to_tsvector('simple', ${t.description} || ' ' || coalesce(${t.notes}, ''))`),
  ],
);

export const expensePayers = pgTable(
  "expense_payers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => groupMembers.id, { onDelete: "cascade" }),
    amountMinor: money("amount_minor").notNull(),
  },
  (t) => [index("expense_payers_expense_idx").on(t.expenseId), index("expense_payers_member_idx").on(t.memberId)],
);

export const expenseShares = pgTable(
  "expense_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => groupMembers.id, { onDelete: "cascade" }),
    amountMinor: money("amount_minor").notNull(),
    weight: numeric("weight", { precision: 18, scale: 6 }).notNull().default("1"),
    checked: boolean("checked").notNull().default(true),
  },
  (t) => [index("expense_shares_expense_idx").on(t.expenseId), index("expense_shares_member_idx").on(t.memberId)],
);

export const expenseItems = pgTable(
  "expense_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amountMinor: money("amount_minor").notNull(),
    quantity: numeric("quantity", { precision: 10, scale: 2 }).notNull().default("1"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("expense_items_expense_idx").on(t.expenseId)],
);

export const expenseItemShares = pgTable(
  "expense_item_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => expenseItems.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => groupMembers.id, { onDelete: "cascade" }),
    amountMinor: money("amount_minor").notNull(),
  },
  (t) => [index("expense_item_shares_item_idx").on(t.itemId)],
);

export const expenseComments = pgTable(
  "expense_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("expense_comments_expense_idx").on(t.expenseId)],
);

export const expenseRevisions = pgTable(
  "expense_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    editorId: uuid("editor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull().default("update"),
    snapshot: jsonb("snapshot").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("expense_revisions_expense_idx").on(t.expenseId)],
);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
    expenseId: uuid("expense_id").references(() => expenses.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("attachments_expense_idx").on(t.expenseId)],
);

/* ------------------------------------------------------------------ settlements */

export const settlements = pgTable(
  "settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    fromMemberId: uuid("from_member_id")
      .notNull()
      .references(() => groupMembers.id, { onDelete: "cascade" }),
    toMemberId: uuid("to_member_id")
      .notNull()
      .references(() => groupMembers.id, { onDelete: "cascade" }),
    amountMinor: money("amount_minor").notNull(),
    currency: text("currency").notNull().default("USD"),
    fxRate: rate("fx_rate").notNull().default("1"),
    baseAmountMinor: money("base_amount_minor").notNull(),
    baseCurrency: text("base_currency").notNull().default("USD"),
    settledAt: timestamp("settled_at", { withTimezone: true }).notNull().defaultNow(),
    method: settlementMethodEnum("method").notNull().default("cash"),
    note: text("note"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("settlements_group_idx").on(t.groupId), index("settlements_from_idx").on(t.fromMemberId)],
);

/* ------------------------------------------------------------------ activity */

export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    expenseId: uuid("expense_id").references(() => expenses.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("activity_group_idx").on(t.groupId, t.createdAt), index("activity_actor_idx").on(t.actorId)],
);

/* ------------------------------------------------------------------ notifications */

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp("read_at", { withTimezone: true }),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/** Development mailbox: every outbound email is also written here so the UI can show it. */
export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ recurring */

export const recurringExpenses = pgTable(
  "recurring_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    template: jsonb("template").$type<Record<string, unknown>>().notNull(),
    frequency: recurrenceFrequencyEnum("frequency").notNull().default("monthly"),
    interval: integer("interval").notNull().default(1),
    anchor: timestamp("anchor", { withTimezone: true }).notNull(),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
    endDate: timestamp("end_date", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    paused: boolean("paused").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("recurring_next_run_idx").on(t.nextRunAt), index("recurring_group_idx").on(t.groupId)],
);

/* ------------------------------------------------------------------ budgets */

export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    name: text("name").notNull().default("Budget"),
    amountMinor: money("amount_minor").notNull(),
    currency: text("currency").notNull().default("USD"),
    period: budgetPeriodEnum("period").notNull().default("monthly"),
    startsOn: date("starts_on").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("budgets_user_idx").on(t.userId)],
);

export const savedSearches = pgTable(
  "saved_searches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    query: jsonb("query").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("saved_searches_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ fx */

export const fxRates = pgTable(
  "fx_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    base: text("base").notNull(),
    quote: text("quote").notNull(),
    rate: rate("rate").notNull(),
    asOf: timestamp("as_of", { withTimezone: true }).notNull().defaultNow(),
    source: text("source").notNull().default("open.er-api.com"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("fx_rates_pair_key").on(t.base, t.quote)],
);

/* ------------------------------------------------------------------ agents (auth.md) */

export const agentRegistrations = pgTable(
  "agent_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: agentTypeEnum("type").notNull(),
    status: agentStatusEnum("status").notNull().default("pending_claim"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    email: text("email"),
    clientName: text("client_name"),
    clientVersion: text("client_version"),
    userAgent: text("user_agent"),
    scopePreClaim: text("scope_pre_claim").array().notNull().default(sql`ARRAY['chipin.read']::text[]`),
    scopePostClaim: text("scope_post_claim").array().notNull().default(sql`ARRAY['chipin.read','chipin.write','chipin.profile']::text[]`),
    claimTokenHash: text("claim_token_hash"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    identityAssertionJti: text("identity_assertion_jti"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("agent_registrations_claim_token_key").on(t.claimTokenHash),
    index("agent_registrations_user_idx").on(t.userId),
  ],
);

export const agentClaimAttempts = pgTable(
  "agent_claim_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registrationId: uuid("registration_id")
      .notNull()
      .references(() => agentRegistrations.id, { onDelete: "cascade" }),
    userCodeHash: text("user_code_hash").notNull(),
    attemptTokenHash: text("attempt_token_hash").notNull(),
    email: text("email"),
    status: claimStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("agent_claims_attempt_token_key").on(t.attemptTokenHash),
    index("agent_claims_registration_idx").on(t.registrationId),
  ],
);

export const agentTokens = pgTable(
  "agent_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registrationId: uuid("registration_id")
      .notNull()
      .references(() => agentRegistrations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    scopes: text("scopes").array().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("agent_tokens_hash_key").on(t.tokenHash), index("agent_tokens_registration_idx").on(t.registrationId)],
);

export const agentEvents = pgTable(
  "agent_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registrationId: uuid("registration_id").references(() => agentRegistrations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    tool: text("tool"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("agent_events_registration_idx").on(t.registrationId, t.createdAt)],
);

/* ------------------------------------------------------------------ relations (query ergonomics) */

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  memberships: many(groupMembers),
  createdExpenses: many(expenses),
}));

export const groupsRelations = relations(groups, ({ many }) => ({
  members: many(groupMembers),
  expenses: many(expenses),
  settlements: many(settlements),
}));

export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
  group: one(groups, { fields: [groupMembers.groupId], references: [groups.id] }),
  user: one(users, { fields: [groupMembers.userId], references: [users.id] }),
}));

export const expensesRelations = relations(expenses, ({ one, many }) => ({
  group: one(groups, { fields: [expenses.groupId], references: [groups.id] }),
  payers: many(expensePayers),
  shares: many(expenseShares),
  items: many(expenseItems),
  comments: many(expenseComments),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Group = typeof groups.$inferSelect;
export type GroupMember = typeof groupMembers.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type AgentRegistration = typeof agentRegistrations.$inferSelect;
export type AgentToken = typeof agentTokens.$inferSelect;
