import { PageHeader } from "@/components/page-header";

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Expense" title="Expense detail" subtitle={`Payers, shares, items, comments and history for ${id}.`} />
    </div>
  );
}
