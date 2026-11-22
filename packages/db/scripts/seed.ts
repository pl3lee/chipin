import "dotenv/config";
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import { eq, sql } from "drizzle-orm";
import {
  activityEvents,
  agentEvents,
  agentRegistrations,
  budgets,
  categories,
  createDb,
  expensePayers,
  expenseShares,
  expenses,
  friendships,
  groupMembers,
  groups,
  notifications,
  recurringExpenses,
  savedSearches,
  settlements,
  users,
} from "../src/index.js";
import { convertMinor, getCurrency, resolvePayers, resolveSplits, type SplitMethod } from "@chipin/domain";

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, k: number, o: object) => Promise<Buffer>;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const db = createDb(url, { max: 2 });
const password = process.env.SEED_PASSWORD ?? "password123";
const now = Date.now();
const daysAgo = (n: number) => new Date(now - n * 86_400_000);
const daysAhead = (n: number) => new Date(now + n * 86_400_000);

const [existing] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
if ((existing?.count ?? 0) > 0 && process.env.SEED_FORCE !== "1") {
  console.error(`Refusing to seed: ${existing?.count} users already exist. Set SEED_FORCE=1 to wipe.`);
  process.exit(1);
}

console.log("[seed] wiping demo data");
await db.$client`truncate table users, groups, categories, fx_rates, agent_registrations, email_outbox cascade`;

/* ---------------------------------------------------------------- users */

const passwordHash = await hashPassword(password);
const palette = ["#17624a", "#d9553a", "#c98a1f", "#3d6f9e", "#7a4d8f"];

async function addUser(input: {
  name: string;
  /** Login handle: username-only sign-in (AUTH_MODE=simple) types this instead of an email. */
  username: string;
  email: string;
  plan?: "free" | "pro";
  color: number;
  currency?: string;
}) {
  const [row] = await db
    .insert(users)
    .values({
      name: input.name,
      username: input.username,
      email: input.email,
      passwordHash,
      emailVerifiedAt: daysAgo(40),
      avatarColor: palette[input.color % palette.length]!,
      defaultCurrency: input.currency ?? "USD",
      plan: input.plan ?? "free",
      proSince: input.plan === "pro" ? daysAgo(30) : null,
      timezone: "America/Los_Angeles",
      lastActiveAt: daysAgo(0),
    })
    .returning({ id: users.id });
  return row!.id;
}

const maya = await addUser({ name: "Maya Chen", username: "maya", email: "maya@example.com", plan: "pro", color: 0 });
const jonas = await addUser({ name: "Jonas Weber", username: "jonas", email: "jonas@example.com", color: 1, currency: "EUR" });
const priya = await addUser({ name: "Priya Raman", username: "priya", email: "priya@example.com", plan: "pro", color: 2 });
const sam = await addUser({ name: "Sam Okafor", username: "sam", email: "sam@example.com", color: 3 });
const dev = await addUser({ name: "Dev Tester", username: "dev", email: "dev@example.com", plan: "pro", color: 4 });

/** Seed fixtures use friendly keys ("maya"); the database needs uuids. */
const userKey = new Map<string, string>([
  ["maya", maya],
  ["jonas", jonas],
  ["priya", priya],
  ["sam", sam],
  ["dev", dev],
]);
const resolveKey = (key: string) => userKey.get(key) ?? key;
console.log("[seed] users: maya, jonas, priya, sam, dev @example.com / " + password);

/* ---------------------------------------------------------------- friendships */

for (const [a, b] of [
  [maya, jonas],
  [maya, priya],
  [maya, sam],
  [jonas, priya],
  [priya, sam],
] as [string, string][]) {
  await db.insert(friendships).values({ requesterId: a, addresseeId: b, status: "accepted", respondedAt: daysAgo(35) });
}

/* ---------------------------------------------------------------- categories */

const systemCategories = [
  ["Groceries", "shopping-basket", "#17624a"],
  ["Dining out", "utensils", "#d9553a"],
  ["Rent", "home", "#3d6f9e"],
  ["Utilities", "zap", "#c98a1f"],
  ["Transport", "tram-front", "#7a4d8f"],
  ["Travel", "plane", "#2f7f8f"],
  ["Entertainment", "ticket", "#b4506f"],
  ["Household", "sofa", "#6b7a3f"],
  ["Health", "heart-pulse", "#a35b2f"],
  ["Other", "receipt", "#726c5c"],
] as const;

const categoryIds = new Map<string, string>();
for (const [name, icon, color] of systemCategories) {
  const [row] = await db
    .insert(categories)
    .values({ name, icon, color, isSystem: true, sortOrder: systemCategories.findIndex((c) => c[0] === name) })
    .returning({ id: categories.id });
  categoryIds.set(name, row!.id);
}
const cat = (name: string) => categoryIds.get(name)!;

/* ---------------------------------------------------------------- groups */

async function addGroup(input: {
  name: string;
  emoji: string;
  type: "trip" | "house" | "couple" | "other";
  currency: string;
  ownerId: string;
  color: string;
  members: { userId?: string; guestName?: string; role?: "owner" | "admin" | "member" }[];
  simplifyDebts?: boolean;
}) {
  const [group] = await db
    .insert(groups)
    .values({
      name: input.name,
      emoji: input.emoji,
      type: input.type,
      currency: input.currency,
      createdBy: input.ownerId,
      coverColor: input.color,
      simplifyDebts: input.simplifyDebts ?? true,
      createdAt: daysAgo(45),
    })
    .returning({ id: groups.id });
  const memberIds = new Map<string, string>();
  for (const member of input.members) {
    const [row] = await db
      .insert(groupMembers)
      .values({
        groupId: group!.id,
        userId: member.userId ?? null,
        guestName: member.guestName ?? null,
        role: member.role ?? "member",
        joinedAt: daysAgo(44),
      })
      .returning({ id: groupMembers.id });
    memberIds.set(member.userId ?? member.guestName ?? "?", row!.id);
  }
  return { id: group!.id, memberIds };
}

const lisbon = await addGroup({
  name: "Lisbon, finally",
  emoji: "🌊",
  type: "trip",
  currency: "EUR",
  ownerId: maya,
  color: "#17624a",
  members: [
    { userId: maya, role: "owner" },
    { userId: jonas },
    { userId: priya },
    { userId: sam },
    { guestName: "Tomas (Jonas's brother)" },
  ],
});

const apartment = await addGroup({
  name: "Apartment 4B",
  emoji: "🏠",
  type: "house",
  currency: "USD",
  ownerId: maya,
  color: "#3d6f9e",
  members: [
    { userId: maya, role: "owner" },
    { userId: jonas },
    { userId: sam },
  ],
});

const bigSur = await addGroup({
  name: "Big Sur weekend",
  emoji: "🌲",
  type: "trip",
  currency: "USD",
  ownerId: priya,
  color: "#c98a1f",
  members: [
    { userId: priya, role: "owner" },
    { userId: maya },
    { userId: sam },
  ],
});

/* ---------------------------------------------------------------- expenses */

let expenseCount = 0;
let activityCount = 0;

async function addExpense(input: {
  group: { id: string; memberIds: Map<string, string> };
  description: string;
  amountMinor: number;
  currency: string;
  fxRate?: number;
  paidBy: string[];
  method: SplitMethod;
  participantUserIds?: string[];
  weights?: Record<string, number>;
  exact?: Record<string, number>;
  category: string;
  date: Date;
  notes?: string;
  actorId: string;
  reimbursable?: boolean;
}) {
  const groupRow = await db.select().from(groups).where(eq(groups.id, input.group.id)).limit(1);
  const baseCurrency = groupRow[0]!.currency;
  const fxRate = input.fxRate ?? 1;
  const baseAmountMinor = convertMinor(input.amountMinor, fxRate, {
    fromMinorUnits: getCurrency(input.currency).minorUnits,
    toMinorUnits: getCurrency(baseCurrency).minorUnits,
  });

  const weights = input.weights
    ? Object.fromEntries(Object.entries(input.weights).map(([key, value]) => [resolveKey(key), value]))
    : undefined;
  const exact = input.exact
    ? Object.fromEntries(Object.entries(input.exact).map(([key, value]) => [resolveKey(key), value]))
    : undefined;
  const paidBy = input.paidBy.map(resolveKey);
  const participants = (input.participantUserIds ?? [...input.group.memberIds.keys()]).map(resolveKey);
  const participantsFiltered = participants.filter((key) => input.group.memberIds.has(key));
  const sharesRaw = resolveSplits({
    total: input.amountMinor,
    method: input.method,
    participants: participantsFiltered.map((key) => ({
      key,
      weight: weights?.[key] ?? 1,
      amount: input.method === "exact" ? exact?.[key] ?? 0 : undefined,
    })),
  });
  const payersRaw = resolvePayers({
    total: input.amountMinor,
    payers: paidBy
      .filter((key) => input.group.memberIds.has(key))
      .map((key) => ({ key, amount: Math.round(input.amountMinor / paidBy.length) })),
  });
  // fix rounding on the last payer so the sum is exact
  const payerDelta = input.amountMinor - payersRaw.reduce((a, b) => a + b.amount, 0);
  if (payerDelta !== 0 && payersRaw.length > 0) payersRaw[payersRaw.length - 1]!.amount += payerDelta;

  const [expense] = await db
    .insert(expenses)
    .values({
      groupId: input.group.id,
      createdBy: input.actorId,
      description: input.description,
      amountMinor: input.amountMinor,
      currency: input.currency,
      fxRate: String(fxRate),
      baseAmountMinor,
      baseCurrency,
      categoryId: cat(input.category),
      spentAt: input.date,
      notes: input.notes ?? null,
      reimbursable: input.reimbursable ?? false,
      splitMethod: input.method,
      createdAt: input.date,
      updatedAt: input.date,
    })
    .returning({ id: expenses.id });

  for (const payer of payersRaw) {
    await db.insert(expensePayers).values({
      expenseId: expense!.id,
      memberId: input.group.memberIds.get(payer.key)!,
      amountMinor: payer.amount,
    });
  }
  for (const share of sharesRaw) {
    await db.insert(expenseShares).values({
      expenseId: expense!.id,
      memberId: input.group.memberIds.get(share.key)!,
      amountMinor: share.amount,
      weight: String(share.weight),
    });
  }

  const [actor] = await db.select({ name: users.name }).from(users).where(eq(users.id, input.actorId)).limit(1);
  await db.insert(activityEvents).values({
    groupId: input.group.id,
    expenseId: expense!.id,
    actorId: input.actorId,
    type: "expense.created",
    data: {
      summary: `${actor?.name ?? "Someone"} added "${input.description}"`,
      description: input.description,
      amountMinor: input.amountMinor,
      currency: input.currency,
    },
    createdAt: input.date,
  });
  activityCount += 1;
  expenseCount += 1;
  return expense!.id;
}

const mayaKey = maya;
await addExpense({
  group: lisbon,
  description: "Airbnb in Alfama, 4 nights",
  amountMinor: 148000,
  currency: "EUR",
  paidBy: ["maya"],
  method: "equal",
  category: "Travel",
  date: daysAgo(21),
  actorId: maya,
});
await addExpense({
  group: lisbon,
  description: "Dinner at Time Out Market",
  amountMinor: 12640,
  currency: "EUR",
  paidBy: ["jonas"],
  method: "equal",
  participantUserIds: ["maya", "jonas", "priya", "sam"],
  category: "Dining out",
  date: daysAgo(19),
  actorId: jonas,
});
await addExpense({
  group: lisbon,
  description: "Tram passes",
  amountMinor: 4800,
  currency: "EUR",
  paidBy: ["priya"],
  method: "equal",
  category: "Transport",
  date: daysAgo(20),
  actorId: priya,
});
await addExpense({
  group: lisbon,
  description: "Pastéis de Belém (all of them)",
  amountMinor: 2340,
  currency: "EUR",
  paidBy: ["sam"],
  method: "shares",
  weights: { maya: 2, jonas: 1, priya: 1, sam: 1, "Tomas (Jonas's brother)": 2 },
  category: "Dining out",
  date: daysAgo(18),
  actorId: sam,
});
await addExpense({
  group: lisbon,
  description: "Sintra day trip — train + tickets",
  amountMinor: 9600,
  currency: "EUR",
  paidBy: ["maya"],
  method: "exact",
  exact: { maya: 2400, jonas: 2400, priya: 2400, sam: 2400 },
  category: "Travel",
  date: daysAgo(17),
  actorId: maya,
});
await addExpense({
  group: lisbon,
  description: "Wine shop (Jonas owes extra)",
  amountMinor: 6450,
  currency: "EUR",
  paidBy: ["jonas"],
  method: "adjustment",
  weights: {},
  exact: { jonas: 2450, maya: 1000 },
  category: "Entertainment",
  date: daysAgo(16),
  actorId: jonas,
});
await addExpense({
  group: lisbon,
  description: "Flights (booked in USD)",
  amountMinor: 128000,
  currency: "USD",
  fxRate: 0.92,
  paidBy: ["priya"],
  method: "equal",
  participantUserIds: ["maya", "jonas", "priya", "sam"],
  category: "Travel",
  date: daysAgo(30),
  actorId: priya,
  notes: "Booked before we picked the group currency. Rate from the card statement.",
});

await addExpense({
  group: apartment,
  description: "Rent — November",
  amountMinor: 240000,
  currency: "USD",
  paidBy: ["maya"],
  method: "equal",
  category: "Rent",
  date: daysAgo(12),
  actorId: maya,
});
await addExpense({
  group: apartment,
  description: "Internet + water",
  amountMinor: 12640,
  currency: "USD",
  paidBy: ["jonas"],
  method: "percent",
  weights: { maya: 40, jonas: 30, sam: 30 },
  category: "Utilities",
  date: daysAgo(10),
  actorId: jonas,
});
await addExpense({
  group: apartment,
  description: "Groceries run",
  amountMinor: 8920,
  currency: "USD",
  paidBy: ["sam"],
  method: "equal",
  category: "Groceries",
  date: daysAgo(6),
  actorId: sam,
});
await addExpense({
  group: apartment,
  description: "New kettle + mop",
  amountMinor: 4350,
  currency: "USD",
  paidBy: ["maya", "jonas"],
  method: "equal",
  category: "Household",
  date: daysAgo(4),
  actorId: maya,
});

await addExpense({
  group: bigSur,
  description: "Cabin, 2 nights",
  amountMinor: 64000,
  currency: "USD",
  paidBy: ["priya"],
  method: "equal",
  category: "Travel",
  date: daysAgo(38),
  actorId: priya,
});
await addExpense({
  group: bigSur,
  description: "Gas + snacks",
  amountMinor: 9840,
  currency: "USD",
  paidBy: ["sam"],
  method: "equal",
  category: "Transport",
  date: daysAgo(37),
  actorId: sam,
});
await addExpense({
  group: bigSur,
  description: "Dinner at Nepenthe",
  amountMinor: 18320,
  currency: "USD",
  paidBy: ["maya"],
  method: "shares",
  weights: { priya: 2, maya: 1, sam: 1 },
  category: "Dining out",
  date: daysAgo(37),
  actorId: maya,
});

/* ---------------------------------------------------------------- settlements */

await db.insert(settlements).values({
  groupId: lisbon.id,
  createdBy: jonas,
  fromMemberId: lisbon.memberIds.get(jonas)!,
  toMemberId: lisbon.memberIds.get(maya)!,
  amountMinor: 8000,
  currency: "EUR",
  baseAmountMinor: 8000,
  baseCurrency: "EUR",
  settledAt: daysAgo(9),
  method: "wise",
  note: "Partial — flights",
  createdAt: daysAgo(9),
});

await db.insert(settlements).values({
  groupId: apartment.id,
  createdBy: sam,
  fromMemberId: apartment.memberIds.get(sam)!,
  toMemberId: apartment.memberIds.get(jonas)!,
  amountMinor: 3792,
  currency: "USD",
  baseAmountMinor: 3792,
  baseCurrency: "USD",
  settledAt: daysAgo(3),
  method: "venmo",
  note: "Internet share",
  createdAt: daysAgo(3),
});

await db.insert(activityEvents).values({
  groupId: lisbon.id,
  actorId: jonas,
  type: "settlement.created",
  data: { summary: "Jonas paid Maya €80.00", amountMinor: 8000, currency: "EUR" },
  createdAt: daysAgo(9),
});

/* ---------------------------------------------------------------- recurring + budgets + saved searches */

// Recurring templates are validated with createExpenseSchema, so they carry member ids and shares.
const aptMaya = apartment.memberIds.get(maya)!;
const aptJonas = apartment.memberIds.get(jonas)!;
const aptSam = apartment.memberIds.get(sam)!;

await db.insert(recurringExpenses).values({
  groupId: apartment.id,
  createdBy: maya,
  template: {
    groupId: apartment.id,
    description: "Rent",
    amountMinor: 240000,
    currency: "USD",
    categoryId: cat("Rent"),
    splitMethod: "equal",
    payers: [{ memberId: aptMaya, amountMinor: 240000 }],
    shares: [{ memberId: aptMaya }, { memberId: aptJonas }, { memberId: aptSam }],
  },
  frequency: "monthly",
  interval: 1,
  anchor: daysAgo(12),
  nextRunAt: daysAhead(18),
  lastRunAt: daysAgo(12),
  createdAt: daysAgo(40),
});

await db.insert(recurringExpenses).values({
  groupId: apartment.id,
  createdBy: jonas,
  template: {
    groupId: apartment.id,
    description: "Internet + water",
    amountMinor: 12640,
    currency: "USD",
    categoryId: cat("Utilities"),
    splitMethod: "percent",
    payers: [{ memberId: aptJonas, amountMinor: 12640 }],
    shares: [
      { memberId: aptMaya, weight: 40 },
      { memberId: aptJonas, weight: 30 },
      { memberId: aptSam, weight: 30 },
    ],
  },
  frequency: "monthly",
  interval: 1,
  anchor: daysAgo(10),
  nextRunAt: daysAhead(20),
  lastRunAt: daysAgo(10),
  createdAt: daysAgo(40),
});

await db.insert(budgets).values({
  userId: maya,
  categoryId: cat("Dining out"),
  name: "Dining out",
  amountMinor: 40000,
  currency: "USD",
  period: "monthly",
  startsOn: new Date(now - 20 * 86_400_000).toISOString().slice(0, 10),
});

await db.insert(budgets).values({
  userId: maya,
  name: "Everything else",
  amountMinor: 180000,
  currency: "USD",
  period: "monthly",
  startsOn: new Date(now - 20 * 86_400_000).toISOString().slice(0, 10),
});

await db.insert(savedSearches).values({
  userId: maya,
  name: "Lisbon food",
  query: { groupId: lisbon.id, categoryId: cat("Dining out"), q: "dinner" },
});

/* ---------------------------------------------------------------- notifications + agents */

for (const [userId, title, body, type] of [
  [maya, "Jonas paid you €80.00", "Settle up in Lisbon, finally", "settlement"],
  [maya, "New expense in Apartment 4B", "Sam added Groceries run", "expense_added"],
  [maya, "Weekly digest is ready", "You spent $312.40 across 3 groups", "digest"],
  [dev, "Welcome to ChipIn", "Start by creating a group or connecting an agent.", "welcome"],
] as [string, string, string, string][]) {
  await db.insert(notifications).values({ userId, title, body, type, createdAt: daysAgo(2) });
}

const [agent] = await db
  .insert(agentRegistrations)
  .values({
    type: "service_auth",
    status: "active",
    userId: maya,
    email: "maya@example.com",
    clientName: "Claude Desktop",
    clientVersion: "1.62",
    userAgent: "claude-desktop/1.62 (darwin)",
    scopePreClaim: ["chipin.read"],
    scopePostClaim: ["chipin.read", "chipin.write", "chipin.profile"],
    claimExpiresAt: daysAgo(20),
    lastUsedAt: daysAgo(1),
    createdAt: daysAgo(20),
  })
  .returning({ id: agentRegistrations.id });

for (const [action, tool, offset] of [
  ["token.issued", null, 60],
  ["tool.call", "get_balances", 47],
  ["tool.call", "create_expense", 30],
  ["tool.call", "list_expenses", 12],
] as [string, string | null, number][]) {
  await db.insert(agentEvents).values({
    registrationId: agent!.id,
    userId: maya,
    action,
    tool,
    payload: tool ? { groupId: lisbon.id } : {},
    createdAt: daysAgo(offset / 1440),
  });
}

const [pendingAgent] = await db
  .insert(agentRegistrations)
  .values({
    type: "anonymous",
    status: "pending_claim",
    clientName: "Cursor (pending)",
    userAgent: "cursor/1.4",
    claimExpiresAt: daysAhead(1),
    createdAt: daysAgo(0),
  })
  .returning({ id: agentRegistrations.id });

console.log(`[seed] done: ${expenseCount} expenses, ${activityCount} events, 3 groups, 5 users`);
console.log(`[seed] sign in as dev@example.com / ${password} (Pro) or maya@example.com (Pro)`);
console.log("[seed] username-only sign-in: maya, jonas, priya, sam, dev (AUTH_MODE=simple)");
console.log(`[seed] pending agent registration: ${pendingAgent!.id}`);

await db.$client.end();
