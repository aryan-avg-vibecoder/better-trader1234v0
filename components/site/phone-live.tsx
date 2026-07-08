"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ChevronLeft, Mic, Phone, Plus, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo";

export interface ChatItem {
  from: "user" | "bot";
  body: React.ReactNode;
  time: string;
}

/**
 * A WhatsApp conversation that performs itself: the trade arrives, the bot
 * "types", the confirmation pops in — then the scene resets and replays.
 * Fixed-height stage so the loop never shifts layout.
 */
export function PhoneLive({
  items,
  className,
  animate = true,
}: {
  items: ChatItem[];
  className?: string;
  animate?: boolean;
}) {
  const [visible, setVisible] = useState(animate ? 0 : items.length);
  const [typing, setTyping] = useState(false);
  const [fading, setFading] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (!animate) return;

    let cancelled = false;
    const schedule = (fn: () => void, at: number) => {
      timers.current.push(setTimeout(() => !cancelled && fn(), at));
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      schedule(() => setVisible(items.length), 0);
      const saved = timers.current;
      return () => {
        cancelled = true;
        saved.forEach(clearTimeout);
      };
    }

    function runCycle() {
      setVisible(0);
      setTyping(false);
      setFading(false);
      let t = 700;
      items.forEach((item, i) => {
        if (item.from === "bot") {
          schedule(() => setTyping(true), t);
          t += 1400;
        }
        schedule(() => {
          setTyping(false);
          setVisible(i + 1);
        }, t);
        t += item.from === "user" ? 1000 : 1300;
      });
      t += 3600;
      schedule(() => setFading(true), t);
      t += 750;
      schedule(runCycle, t);
    }

    runCycle();
    const saved = timers.current;
    return () => {
      cancelled = true;
      saved.forEach(clearTimeout);
    };
  }, [animate, items]);

  return (
    <div
      className={cn(
        "relative w-[300px] rounded-[2.9rem] p-[9px] sm:w-[318px]",
        "bg-[linear-gradient(160deg,oklch(0.42_0.02_150/0.85),oklch(0.16_0.012_160)_30%,oklch(0.13_0.01_160)_68%,oklch(0.36_0.02_120/0.7))]",
        "shadow-[0_40px_90px_-24px_rgba(0,0,0,0.75),0_18px_40px_-20px_oklch(0.835_0.18_153/0.18)]",
        className
      )}
      role="img"
      aria-label="A WhatsApp chat where a trade is texted and instantly journaled by Better Trader"
    >
      {/* screen */}
      <div className="relative flex h-[560px] flex-col overflow-hidden rounded-[2.35rem] bg-[oklch(0.115_0.008_160)]">
        {/* dynamic island */}
        <div className="absolute top-2.5 left-1/2 z-20 h-[24px] w-[86px] -translate-x-1/2 rounded-full bg-black" />

        {/* WA header */}
        <div className="relative z-10 flex items-center gap-2 border-b border-foreground/6 bg-[oklch(0.155_0.011_160)] px-3 pt-9 pb-2.5">
          <ChevronLeft className="size-4.5 text-muted-foreground" aria-hidden />
          <LogoMark className="size-8 rounded-full" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[13.5px] font-semibold">Better Trader</p>
            <p className="flex items-center gap-1.5 text-[10.5px] text-primary">
              <span className="pulse-dot size-1.5 rounded-full bg-primary" aria-hidden />
              online
            </p>
          </div>
          <Video className="size-4.5 text-muted-foreground" aria-hidden />
          <Phone className="ml-2.5 size-4 text-muted-foreground" aria-hidden />
        </div>

        {/* chat surface */}
        <div
          className={cn(
            "relative flex flex-1 flex-col justify-end gap-2 overflow-hidden px-2.5 pb-3 transition-opacity duration-700",
            fading && "opacity-0"
          )}
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44'%3E%3Cg fill='none' stroke='%23ece9d6' stroke-opacity='0.045'%3E%3Cpath d='M8 10h6M11 7v6'/%3E%3Ccircle cx='32' cy='30' r='2.5'/%3E%3Cpath d='M26 8l3 3M29 8l-3 3'/%3E%3C/g%3E%3C/svg%3E\")",
          }}
        >
          <div className="mx-auto mb-1 rounded-md bg-foreground/6 px-2.5 py-1 text-[9.5px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
            Today
          </div>

          {items.slice(0, visible).map((m, i) => (
            <div
              key={i}
              className={cn(
                "bubble-in max-w-[86%] rounded-2xl px-3 py-2 text-[12.5px] leading-snug shadow-sm",
                m.from === "user"
                  ? "self-end rounded-br-md bg-[oklch(0.36_0.075_152)] text-[oklch(0.97_0.01_120)]"
                  : "self-start rounded-bl-md bg-[oklch(0.205_0.014_160)] text-card-foreground"
              )}
              style={
                {
                  "--bubble-origin": m.from === "user" ? "right bottom" : "left bottom",
                } as React.CSSProperties
              }
            >
              {m.body}
              <span
                className={cn(
                  "mt-1 flex items-center justify-end gap-1 text-[9.5px]",
                  m.from === "user" ? "text-[oklch(0.85_0.03_140)]" : "text-muted-foreground"
                )}
              >
                {m.time}
                {m.from === "user" && (
                  <svg viewBox="0 0 18 10" className="h-2.5 w-4 fill-none stroke-[oklch(0.75_0.09_210)]" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M1 5.5 L4 8.5 L9.5 1.5" />
                    <path d="M8 5.5 L11 8.5 L16.5 1.5" />
                  </svg>
                )}
              </span>
            </div>
          ))}

          {typing && (
            <div className="bubble-in flex w-fit items-center gap-1 self-start rounded-2xl rounded-bl-md bg-[oklch(0.205_0.014_160)] px-3.5 py-2.5">
              {[0, 1, 2].map((d) => (
                <span
                  key={d}
                  className="typing-dot size-1.5 rounded-full bg-muted-foreground"
                  style={{ animationDelay: `${d * 0.18}s` }}
                />
              ))}
            </div>
          )}
        </div>

        {/* input bar */}
        <div className="flex items-center gap-2 border-t border-foreground/6 bg-[oklch(0.155_0.011_160)] px-2.5 py-2">
          <Plus className="size-4.5 text-muted-foreground" aria-hidden />
          <div className="flex h-8 flex-1 items-center rounded-full bg-foreground/8 px-3 text-[11.5px] text-muted-foreground">
            Message
          </div>
          <Camera className="size-4.5 text-muted-foreground" aria-hidden />
          <span className="flex size-8 items-center justify-center rounded-full bg-primary" aria-hidden>
            <Mic className="size-4 text-primary-foreground" />
          </span>
        </div>
      </div>
    </div>
  );
}
