import { z } from "zod";
import type { CategoryDTO } from "@chipin/contracts";
import type { Category, User } from "@chipin/db";
import { requirePro } from "../entitlements";
import { conflict, forbidden, notFound } from "../errors";
import * as repo from "./repo";

/**
 * Categories are per-user configuration: system rows are shared and read-only, custom rows
 * are a Pro feature. Input schemas live here because @chipin/contracts has no categories
 * file yet (see the integration notes).
 */

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(40),
  icon: z.string().trim().min(1).max(40).default("receipt"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1f7a5a"),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export function toCategoryDTO(category: Category): CategoryDTO {
  return {
    id: category.id,
    name: category.name,
    icon: category.icon,
    color: category.color,
    isSystem: category.isSystem || category.ownerId === null,
  };
}

export async function listCategories(user: User): Promise<CategoryDTO[]> {
  const rows = await repo.listCategoriesForUser(user.id);
  return rows.map(toCategoryDTO);
}

function assertEditable(category: Category, userId: string): void {
  if (category.ownerId === null || category.isSystem) {
    throw forbidden("System categories can't be changed. Create your own instead.");
  }
  if (category.ownerId !== userId) throw notFound("Category");
}

export async function createCategory(user: User, input: CreateCategoryInput): Promise<CategoryDTO> {
  requirePro(user, "canUseCustomCategories");
  if (await repo.findOwnedCategoryByName(user.id, input.name)) {
    throw conflict(`You already have a category called "${input.name.trim()}".`);
  }
  const created = await repo.insertCategory({
    ownerId: user.id,
    name: input.name,
    icon: input.icon,
    color: input.color,
  });
  return toCategoryDTO(created);
}

export async function updateCategory(user: User, categoryId: string, input: UpdateCategoryInput): Promise<CategoryDTO> {
  requirePro(user, "canUseCustomCategories");
  const category = await repo.findCategory(categoryId);
  if (!category) throw notFound("Category");
  assertEditable(category, user.id);
  if (input.name && input.name.trim().toLowerCase() !== category.name.toLowerCase()) {
    if (await repo.findOwnedCategoryByName(user.id, input.name)) {
      throw conflict(`You already have a category called "${input.name.trim()}".`);
    }
  }
  const patch: { name?: string; icon?: string; color?: string } = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.icon !== undefined) patch.icon = input.icon;
  if (input.color !== undefined) patch.color = input.color;
  const updated = Object.keys(patch).length > 0 ? await repo.updateCategoryRow(categoryId, patch) : category;
  return toCategoryDTO(updated);
}

export async function deleteCategory(user: User, categoryId: string): Promise<{ ok: true }> {
  requirePro(user, "canUseCustomCategories");
  const category = await repo.findCategory(categoryId);
  if (!category) throw notFound("Category");
  assertEditable(category, user.id);
  await repo.deleteCategoryRow(categoryId);
  return { ok: true };
}
