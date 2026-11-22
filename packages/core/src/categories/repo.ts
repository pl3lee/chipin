import type { Category } from "@chipin/db";
import { categories } from "@chipin/db";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { getDb } from "../db";

/**
 * Categories: shared system rows (owner_id null, read-only) plus each user's own rows.
 * The system set is seeded lazily and guarded by an advisory lock so parallel workers
 * (and parallel web requests) cannot double-insert it.
 */

export interface SystemCategorySeed {
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
}

export const SYSTEM_CATEGORIES: readonly SystemCategorySeed[] = [
  { name: "Groceries", icon: "shopping-cart", color: "#1f7a5a", sortOrder: 10 },
  { name: "Dining out", icon: "utensils", color: "#b4552d", sortOrder: 20 },
  { name: "Rent", icon: "home", color: "#3b6ea5", sortOrder: 30 },
  { name: "Utilities", icon: "zap", color: "#a8761f", sortOrder: 40 },
  { name: "Transport", icon: "car", color: "#2f7d7a", sortOrder: 50 },
  { name: "Travel", icon: "plane", color: "#7a5aa8", sortOrder: 60 },
  { name: "Entertainment", icon: "ticket", color: "#9a3f5f", sortOrder: 70 },
  { name: "Shopping", icon: "shopping-bag", color: "#b4552d", sortOrder: 80 },
  { name: "Health", icon: "heart-pulse", color: "#1f7a5a", sortOrder: 90 },
  { name: "Other", icon: "receipt", color: "#8b8577", sortOrder: 100 },
];

export async function ensureSystemCategories(): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('chipin.system_categories'))`);
    const [row] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(categories)
      .where(and(isNull(categories.ownerId), eq(categories.isSystem, true)));
    if ((row?.total ?? 0) > 0) return;
    await tx.insert(categories).values(
      SYSTEM_CATEGORIES.map((seed) => ({
        ownerId: null,
        name: seed.name,
        icon: seed.icon,
        color: seed.color,
        isSystem: true,
        sortOrder: seed.sortOrder,
      })),
    );
  });
}

export async function listCategoriesForUser(userId: string): Promise<Category[]> {
  await ensureSystemCategories();
  const db = getDb();
  return db
    .select()
    .from(categories)
    .where(or(isNull(categories.ownerId), eq(categories.ownerId, userId)))
    .orderBy(sql`${categories.isSystem} desc`, asc(categories.sortOrder), asc(categories.name));
}

export async function findCategory(id: string): Promise<Category | null> {
  const db = getDb();
  const [row] = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
  return row ?? null;
}

export async function findOwnedCategoryByName(userId: string, name: string): Promise<Category | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.ownerId, userId), sql`lower(${categories.name}) = ${name.trim().toLowerCase()}`))
    .limit(1);
  return row ?? null;
}

export async function insertCategory(input: {
  ownerId: string;
  name: string;
  icon: string;
  color: string;
}): Promise<Category> {
  const db = getDb();
  const [row] = await db
    .insert(categories)
    .values({
      ownerId: input.ownerId,
      name: input.name.trim(),
      icon: input.icon,
      color: input.color,
      isSystem: false,
      sortOrder: 1000,
    })
    .returning();
  if (!row) throw new Error("failed to create category");
  return row;
}

export async function updateCategoryRow(
  id: string,
  patch: { name?: string; icon?: string; color?: string },
): Promise<Category> {
  const db = getDb();
  const [row] = await db.update(categories).set(patch).where(eq(categories.id, id)).returning();
  if (!row) throw new Error("category not found");
  return row;
}

export async function deleteCategoryRow(id: string): Promise<void> {
  const db = getDb();
  await db.delete(categories).where(eq(categories.id, id));
}
