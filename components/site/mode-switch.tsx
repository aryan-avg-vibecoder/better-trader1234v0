import Link from "next/link";

// Segmented "Create account / Log in" switch shown above both auth cards.
export function ModeSwitch({ active }: { active: "signup" | "login" }) {
  const base = "flex-1 rounded-md px-4 py-2 text-center text-sm font-medium transition-colors";
  return (
    <div
      className="flex w-full rounded-lg border border-border bg-muted/40 p-1"
      role="tablist"
      aria-label="Authentication mode"
    >
      <Link
        href="/signup"
        role="tab"
        aria-selected={active === "signup"}
        className={`${base} ${active === "signup" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
      >
        Create account
      </Link>
      <Link
        href="/login"
        role="tab"
        aria-selected={active === "login"}
        className={`${base} ${active === "login" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
      >
        Log in
      </Link>
    </div>
  );
}
