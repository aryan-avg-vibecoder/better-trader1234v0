import { cn } from "@/lib/utils";
import { LogoMark } from "./logo";

export interface ChatMsg {
  from: "user" | "bot";
  lines: React.ReactNode[];
}

// A WhatsApp-style phone frame with scripted chat bubbles — the same visual
// used across the landing hero and the welcome page.
export function PhoneMockup({
  botName = "Better Trader",
  messages,
  className,
}: {
  botName?: string;
  messages: ChatMsg[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "w-full max-w-xs rounded-[2.2rem] border border-border bg-background p-2.5 shadow-2xl shadow-black/40",
        className
      )}
      role="img"
      aria-label={`Preview of a WhatsApp chat with the ${botName} bot`}
    >
      <div className="flex h-full flex-col overflow-hidden rounded-[1.7rem] border border-border/60 bg-[oklch(0.15_0.01_175)]">
        <div className="flex items-center gap-2.5 border-b border-border/60 bg-card px-4 py-3">
          <LogoMark className="size-7 rounded-full" />
          <div className="flex flex-col">
            <span className="text-sm font-semibold leading-tight">{botName}</span>
            <span className="text-[11px] leading-tight text-primary">online</span>
          </div>
        </div>
        <div className="flex min-h-64 flex-col gap-2.5 px-3 py-4">
          {messages.map((m, i) => (
            <div
              key={i}
              className={cn(
                "max-w-[85%] rounded-xl px-3 py-2 text-[12.5px] leading-snug",
                m.from === "user"
                  ? "self-end rounded-br-sm bg-primary text-primary-foreground"
                  : "self-start rounded-bl-sm bg-card text-card-foreground"
              )}
            >
              {m.lines.map((line, j) => (
                <div key={j}>{line}</div>
              ))}
            </div>
          ))}
        </div>
        <div className="mt-auto flex items-center gap-2 border-t border-border/60 bg-card px-3 py-2.5">
          <div className="h-8 flex-1 rounded-full bg-muted px-3 text-xs leading-8 text-muted-foreground">
            Message
          </div>
          <span className="size-8 rounded-full bg-primary" aria-hidden />
        </div>
      </div>
    </div>
  );
}
