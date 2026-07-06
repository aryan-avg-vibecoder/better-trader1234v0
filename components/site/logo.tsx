import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground",
        className
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="size-4.5">
        <path d="M3 15l5-6 4 4 6-8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 5h3v3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2.5", className)} aria-label="Better Trader home">
      <LogoMark />
      <span className="text-sm font-bold tracking-[0.18em] uppercase">Better Trader</span>
    </Link>
  );
}
