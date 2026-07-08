import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Mark: the bt-candles lockup — two phosphor-green candles stepping up into a
 * gold one (noise → order). Geometry is the final bt-candles-mark.svg, drawn
 * once and used everywhere: nav, phone avatar, favicon (app/icon.svg mirrors it).
 * Wrap in `.logo-intro` (via <Logo intro />) to play the assembly animation.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "candle-mark relative flex size-8 items-center justify-center overflow-hidden rounded-[10px]",
        "bg-[linear-gradient(135deg,oklch(0.26_0.04_158),oklch(0.17_0.02_160))]",
        "ring-1 ring-foreground/12",
        className
      )}
      aria-hidden
    >
      <svg viewBox="0 0 120 120" fill="none" className="size-[82%]">
        <g className="candle" style={{ "--candle-delay": "0ms" } as React.CSSProperties}>
          <rect className="wick" x="31" y="52" width="4" height="46" rx="2" fill="#55EA8F" opacity=".55" />
          <rect className="body" x="24" y="62" width="18" height="28" rx="5.5" fill="#55EA8F" />
        </g>
        <g className="candle" style={{ "--candle-delay": "130ms" } as React.CSSProperties}>
          <rect className="wick" x="58" y="34" width="4" height="48" rx="2" fill="#55EA8F" opacity=".55" />
          <rect className="body" x="51" y="44" width="18" height="30" rx="5.5" fill="#55EA8F" />
        </g>
        <g className="candle candle-gold" style={{ "--candle-delay": "280ms" } as React.CSSProperties}>
          <rect className="wick" x="85" y="12" width="4" height="52" rx="2" fill="#F1C15F" opacity=".6" />
          <rect className="body" x="78" y="22" width="18" height="32" rx="5.5" fill="#F1C15F" />
        </g>
      </svg>
    </span>
  );
}

function Wordmark() {
  return (
    <>
      Better&nbsp;<em className="text-gold">Trader</em>
    </>
  );
}

/**
 * Full lockup: candles mark + written wordmark. `intro` plays the brand
 * animation on mount — candles grow out of the baseline one by one, wicks
 * extend, the gold candle lands with a glow, then the wordmark rises.
 */
export function Logo({
  href = "/",
  className,
  intro = false,
}: {
  href?: string;
  className?: string;
  intro?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn("group flex items-center gap-2.5", intro && "logo-intro", className)}
      aria-label="Better Trader home"
    >
      <LogoMark />
      <span className="font-display text-[19px] leading-none tracking-tight">
        {intro ? (
          <span className="line-mask">
            <span style={{ "--line-delay": "460ms" } as React.CSSProperties}>
              <Wordmark />
            </span>
          </span>
        ) : (
          <Wordmark />
        )}
      </span>
    </Link>
  );
}
