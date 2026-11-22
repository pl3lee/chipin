import Link from "next/link";
import { Download, FileJson, FileSpreadsheet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ProGate } from "@/components/insights/pro-gate";

export function DataPanel({ canExport }: { canExport: boolean }) {
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <FileJson className="mt-0.5 size-4 text-green" />
            <div>
              <h2 className="text-[0.95rem] font-semibold">Full account export</h2>
              <p className="text-[0.75rem] text-muted">
                One JSON file: profile, groups, expenses with payers and shares, settlements, comments and your preferences.
              </p>
            </div>
          </div>
          <Badge tone={canExport ? "green" : "amber"}>{canExport ? "included" : "Pro"}</Badge>
        </div>
        {canExport ? (
          <a
            href="/api/me/export"
            download
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-green px-3 text-[0.8125rem] font-medium text-white transition-colors hover:bg-green-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/40 focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <Download className="size-3.5" /> Download account JSON
          </a>
        ) : (
          <div className="mt-3">
            <ProGate compact className="border-0 bg-transparent p-0 shadow-none" title="Export is part of Pro" description="Take a complete machine-readable copy of your ledger whenever you want." />
          </div>
        )}
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <FileSpreadsheet className="mt-0.5 size-4 text-green" />
            <div>
              <h2 className="text-[0.95rem] font-semibold">Expenses CSV</h2>
              <p className="text-[0.75rem] text-muted">
                A spreadsheet-ready row per expense: date, description, group, category, amount, currency and split totals.
              </p>
            </div>
          </div>
          <Badge tone={canExport ? "green" : "amber"}>{canExport ? "included" : "Pro"}</Badge>
        </div>
        {canExport ? (
          <a
            href="/api/export/expenses.csv"
            download
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 text-[0.8125rem] font-medium text-ink transition-colors hover:bg-paper-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green/40"
          >
            <Download className="size-3.5" /> Download expenses.csv
          </a>
        ) : (
          <p className="mt-3 text-[0.75rem] text-muted">
            <Link href="/pro" className="font-medium text-green underline underline-offset-2">Upgrade to Pro</Link> to export. Until then
            every amount is still visible in the app.
          </p>
        )}
      </Card>

      <p className="px-1 text-[0.6875rem] leading-relaxed text-muted">
        Exports reflect every group you can see at download time. Amounts are integer minor units with their currency code, so
        nothing is rounded on the way out.
      </p>
    </div>
  );
}
