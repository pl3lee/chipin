import { PageHeader } from "@/components/page-header";

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="animate-rise">
      <PageHeader eyebrow="Group" title="Group detail" subtitle={`Expenses, balances, settle-up and settings for ${id}.`} />
    </div>
  );
}
