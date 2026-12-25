import { X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { BusyIcon } from "#components/Busy.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip.tsx";
import { cn } from "#lib/utils.ts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What a panel and the buttons beside it cover, in pixels. */
export const PANEL = 420;

/** Whatever lies over the map. */
export const floating = "rounded-[16px] border-[1.5px] border-border bg-card text-card-foreground shadow-[0_3px_14px_rgb(0_0_0/0.22)]";

/** One of the map's own buttons, in a column of them. `busy`: what it switched on is not there yet. */
export function Tool({ icon, label, onClick, on, busy }: { icon: LucideIcon; label: string; onClick: () => void; on?: boolean; busy?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={on}
            onClick={onClick}
            className={cn("grid size-10 place-items-center first:rounded-t-[14px] last:rounded-b-[14px]", FOCUS, on ? "bg-accent text-accent-foreground" : "hover:bg-soft")}
          />
        }
      >
        <BusyIcon icon={icon} busy={busy} className="size-[19px]" strokeWidth={2.3} />
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}

interface SmallProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  on?: boolean;
  faint?: boolean;
  /** What it does is told on pointing at it, where the picture alone does not. */
  tip?: boolean;
  /** At work on the last press. */
  busy?: boolean;
}

/** A small button in a row or a card. */
export function Small({ icon, label, onClick, on, faint, tip, busy }: SmallProps) {
  const button = (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      aria-busy={busy}
      onClick={busy ? undefined : onClick}
      className={cn(
        "grid size-7 flex-none place-items-center rounded-[9px] hover:bg-track",
        FOCUS,
        on === undefined ? "text-muted-foreground hover:text-foreground" : on ? "text-accent-foreground" : "text-faint",
        faint && "opacity-45 hover:opacity-100 focus-visible:opacity-100",
      )}
    >
      <BusyIcon icon={icon} busy={busy} className="size-4" strokeWidth={2.4} />
    </button>
  );
  if (!tip) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A panel beside the map's buttons. */
export function Panel({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <div className={cn(floating, "flex max-h-full w-[352px] max-w-[calc(100cqw-90px)] flex-col")}>
      <div className="flex flex-none items-center gap-0.5 p-2 pb-1.5">
        {title}
        <span className="ml-auto">
          <Small icon={X} label="Close" onClick={onClose} />
        </span>
      </div>
      {children}
    </div>
  );
}

export function Section({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-3 first:mt-0">
      <h3 className="mb-0.5 flex min-h-7 items-center justify-between px-1.5 text-[12px] font-black text-muted-foreground">
        {title}
        {side}
      </h3>
      {children}
    </section>
  );
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={cn("flex h-9 w-full items-center justify-between rounded-[10px] px-1.5 text-[13.5px] font-extrabold hover:bg-soft", FOCUS)}
    >
      {label}
      <span className={cn("h-[22px] w-[38px] rounded-full p-[3px] transition-colors", on ? "bg-primary" : "bg-track")}>
        <span className={cn("block size-4 rounded-full bg-white shadow transition-transform", on && "translate-x-4")} />
      </span>
    </button>
  );
}
