import { cn } from "@/lib/utils";

/** Edge-faded ticker. Content is duplicated for a seamless loop. */
export function Marquee({
  items,
  speed = 36,
  className,
  itemClassName,
}: {
  items: React.ReactNode[];
  speed?: number;
  className?: string;
  itemClassName?: string;
}) {
  const track = (hidden: boolean) => (
    <div
      aria-hidden={hidden || undefined}
      className="marquee-track items-center"
      style={{ "--marquee-speed": `${speed}s` } as React.CSSProperties}
    >
      {items.map((item, i) => (
        <span key={i} className={cn("flex shrink-0 items-center gap-3", itemClassName)}>
          {item}
        </span>
      ))}
    </div>
  );

  return (
    <div className={cn("marquee", className)}>
      {track(false)}
      {track(true)}
    </div>
  );
}
