import type { LucideIcon } from "lucide-react";
import { cn } from "#lib/utils.ts";

/** Something is on its way: where it will stand. `label`: for who does not see it, where no words are beside it. */
export function Busy({ label, className }: { label?: string; className?: string }) {
  return (
    <span role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} data-busy className={cn("busy", className)}>
      <i />
      <i />
      <i />
    </span>
  );
}

/** A button's picture, and the dots in its place while the button is at work. */
export function BusyIcon({ icon: Icon, busy, className, strokeWidth }: { icon: LucideIcon; busy?: boolean; className: string; strokeWidth: number }) {
  return (
    <>
      <Icon className={cn("[grid-area:1/1]", className, busy && "busy-over")} strokeWidth={strokeWidth} />
      {busy ? <Busy className="[grid-area:1/1] text-primary" /> : null}
    </>
  );
}

const WIDTHS = [72, 54, 83, 61, 77, 49, 68, 86, 58];

/** Rows still to come. */
export function Skeleton({ rows }: { rows: number }) {
  return (
    <div role="status" aria-label="Loading" data-busy className="flex flex-col gap-2.5 px-1.5 py-2">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="block h-4 animate-pulse rounded-full bg-track" style={{ width: `${WIDTHS[i % WIDTHS.length]}%`, animationDelay: `${i * 80}ms` }} />
      ))}
    </div>
  );
}
