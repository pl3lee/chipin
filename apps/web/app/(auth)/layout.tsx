import Link from "next/link";
import { Logo } from "@/components/brand";
import { ArrowLeft } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grain grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo />
          <Link href="/" className="inline-flex items-center gap-1 text-[0.75rem] text-muted hover:text-ink">
            <ArrowLeft className="size-3" /> Home
          </Link>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">{children}</div>
        <p className="text-center text-[0.6875rem] text-muted">
          By continuing you agree to keep the group chat civil.
        </p>
      </div>
      <aside className="relative hidden overflow-hidden bg-green text-paper lg:block">
        <div className="absolute inset-0 opacity-[0.14]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)", backgroundSize: "20px 20px" }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <p className="max-w-sm font-display text-4xl leading-[1.05] text-balance">
            “The trip was great. The spreadsheet was not.”
          </p>
          <div className="space-y-3">
            {[
              ["18", "expenses logged in Lisbon"],
              ["2", "transfers to settle everyone"],
              ["€0", "left unaccounted for"],
            ].map(([value, label]) => (
              <div key={label} className="flex items-baseline gap-3 border-b border-white/15 pb-3">
                <span className="numeric font-display text-3xl">{value}</span>
                <span className="text-[0.8125rem] text-paper/70">{label}</span>
              </div>
            ))}
            <p className="pt-3 text-[0.75rem] text-paper/50">ChipIn · split it, don't sweat it</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
