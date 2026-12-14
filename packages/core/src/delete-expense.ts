export const deleteExpenseMutationKey = (expenseId: string) =>
  ["deleteExpense", expenseId] as const
