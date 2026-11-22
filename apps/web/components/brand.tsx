import Link from "next/link";
import { cn } from "@/lib/utils";

export function Logo({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#17624a" />
        <path d="M16 1a15 15 0 0 1 13 7.5H16V1Z" fill="#d9553a" />
        <path d="M29 8.5a15 15 0 0 1-5.5 20.5L16 16l13-7.5Z" fill="#dfeee2" />
        <circle cx="16" cy="16" r="3.2" fill="#f6f1e7" />
      </svg>
      <span className="font-display text-[1.35rem] leading-none tracking-tight">ChipIn</span>
    </span>
  );
}

export function LogoLink({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="transition-opacity hover:opacity-80">
      <Logo />
    </Link>
  );
}
