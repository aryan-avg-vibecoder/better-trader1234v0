import Link from "next/link";

// Segmented "Create account / Log in" switch shown above both auth cards.
export function ModeSwitch({ active }: { active: "signup" | "login" }) {
  const base =
    "flex-1 rounded-full px-4 py-2 text-center text-sm font-medium transition-all duration-300";
  return (
    <div
      className="flex w-full rounded-full border border-border bg-card/50 p-1 backdrop-blur"
      role="tablist"
      aria-label="Authentication mode"
    >
      <Link
        href="/signup"
        role="tab"
        aria-selected={active === "signup"}
        className={`${base} ${
          active === "signup"
            ? "bg-primary text-primary-foreground shadow-[0_0_24px_-6px] shadow-primary/50"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Create account
      </Link>
      <Link
        href="/login"
        role="tab"
        aria-selected={active === "login"}
        className={`${base} ${
          active === "login"
            ? "bg-primary text-primary-foreground shadow-[0_0_24px_-6px] shadow-primary/50"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Log in
      </Link>
    </div>
  );
}
