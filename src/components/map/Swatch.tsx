import { Popover } from "@base-ui/react/popover";
import { Pipette } from "lucide-react";
import { Mark } from "./icons.tsx";
import { cn } from "#lib/utils.ts";
import type { Shape } from "#map/look.ts";
import { SWATCHES } from "#map/settings.ts";

/** A mark in its colour: a click picks another, from those there are or any at all. */
export function Swatch({ shape, colour, of, onPick }: { shape: Shape; colour: string; of: string; onPick: (colour: string) => void }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Colour of ${of}`}
        className="grid size-7 flex-none place-items-center rounded-[9px] outline-none hover:bg-track focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Mark shape={shape} colour={colour} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="left" align="start" sideOffset={8} collisionPadding={8} className="z-40">
          <Popover.Popup aria-label="Colours" className="rounded-[14px] border-[1.5px] border-border bg-popover p-2 text-popover-foreground shadow-lg outline-none">
            <div className="grid grid-cols-8 gap-1">
              {SWATCHES.map((c) => (
                <Popover.Close
                  key={c}
                  aria-label={c}
                  onClick={() => onPick(c)}
                  className={cn("size-6 rounded-[7px] border border-black/25 outline-none focus-visible:ring-2 focus-visible:ring-ring", c === colour && "ring-2 ring-ring")}
                  style={{ background: c }}
                />
              ))}
            </div>
            <label className="relative mt-1.5 flex h-8 cursor-pointer items-center gap-2 rounded-[9px] px-1.5 text-[13px] font-extrabold hover:bg-soft has-focus-visible:ring-2 has-focus-visible:ring-ring">
              <Pipette className="size-4 text-muted-foreground" strokeWidth={2.4} />
              Any colour
              <span className="ml-auto text-[12.5px] font-bold text-muted-foreground tabular-nums">{colour}</span>
              <input type="color" value={colour} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
            </label>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
