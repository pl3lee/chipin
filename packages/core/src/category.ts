/**
 * Whether an expense may use this category. "payment" is a settlement
 * between people, not an expense category, so editors and expense filters
 * leave it out.
 */
export const isExpenseCategory = (categoryId: string): boolean =>
  categoryId !== "payment"

export const expenseCategories = <T extends { id: string }>(
  categories: readonly T[]
): T[] => categories.filter((category) => isExpenseCategory(category.id))
