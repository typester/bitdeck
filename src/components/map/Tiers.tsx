import type { ReactNode } from "react";
import { Busy } from "#components/Busy.tsx";
import { useWatched } from "#lib/watched.ts";
import { count } from "#format.ts";
import { cn } from "#lib/utils.ts";
import type { Kind, Sort } from "#map/kinds.ts";
import { settings, toggle } from "#map/settings.ts";
import { getMap } from "#map/view.ts";

interface TierProps {
  tier: number;
  label: string;
  /** What it covers, on pointing at it. */
  title?: string;
  /** Of what it picked: filled while that shows, only its edge while it is hidden. */
  colour?: string;
  on: boolean;
  onClick: () => void;
}

const [LIGHT, DARK] = ["#ffffff", "#101418"];
const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.3 * r + 0.59 * g + 0.11 * b < 120 ? LIGHT : DARK;
};

export function Tier({ tier, label, title, colour, on, onClick }: TierProps) {
  const style = !colour ? undefined : on ? { background: colour, color: inkOn(colour) } : { boxShadow: `inset 0 0 0 1.5px ${colour}` };
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={title}
      onClick={onClick}
      style={style}
      className={cn(
        "grid h-[23px] w-[20px] place-items-center rounded-[7px] @max-[640px]:h-7 @max-[640px]:w-full @max-[640px]:min-w-5 text-[12px] leading-none font-extrabold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !colour && (on ? "bg-primary text-white" : "bg-soft text-muted-foreground hover:bg-track hover:text-foreground"),
      )}
    >
      {tier}
    </button>
  );
}

function Cell({ kind, tier, names }: { kind: Kind; tier: number; names: ReadonlyMap<number, string> }) {
  const { picks } = useWatched(settings);
  const pick = picks.find((p) => p.key === kind.key);
  const title = [...new Set(kind.ids.map((id) => names.get(id)))].join(", ");
  return <Tier tier={tier} label={`T${tier} ${kind.tag}`} title={title} colour={pick?.colour} on={!!pick?.shown} onClick={() => toggle(kind.key)} />;
}

/** The sorts of resource by tier: a press puts the whole of one on the map, and how many there are goes under its name. */
export function Sorts({ sorts, names }: { sorts: Sort[]; names: ReadonlyMap<number, string> }) {
  const { picks } = useWatched(settings);
  const { resources } = useWatched(getMap().live.counts);
  const over = useWatched(getMap().live.over);
  const shown = new Set(picks.filter((p) => p.shown).map((p) => p.key));
  const many = new Set([...over.values()].flat());
  const told = (kind: Kind | null, i: number): { key: string; text: ReactNode }[] => {
    if (!kind || !shown.has(kind.key)) return [];
    const say = (text: ReactNode) => [{ key: kind.key, text }];
    // Those shown in the dashed square alone are not counted.
    const counts = kind.ids.filter((id) => !many.has(id)).map((id) => resources.get(id));
    if (counts.includes(undefined)) return say(<>T{i + 1} <Busy label="Counting" className="text-primary" /></>);
    const sum = counts.reduce<number>((a, b) => a + b!, 0);
    if (counts.length === kind.ids.length) return say(`T${i + 1} ${count(sum)}`);
    return say(`T${i + 1} ${sum ? `${count(sum)}+` : "nearby"}`);
  };
  // Where the map is as narrow as a phone the tiers go under the name.
  return (
    <div className="mb-1 px-1.5">
      {sorts.map((s) => {
        const counts = s.tiers.flatMap(told);
        return (
          <div key={s.name} className={cn("flex min-h-[28px] items-center gap-2 @max-[640px]:mb-2 @max-[640px]:flex-col @max-[640px]:items-stretch @max-[640px]:gap-1", s.first && "mt-2 first:mt-0")}>
            <span className="min-w-0 flex-1 @max-[640px]:flex @max-[640px]:items-baseline @max-[640px]:justify-between @max-[640px]:gap-3">
              <span className="block text-[13px] leading-[17px] font-extrabold whitespace-nowrap">{s.name}</span>
              {counts.length ? (
                <span className="flex flex-wrap gap-x-2 pb-0.5 text-[11.5px] leading-[13px] font-bold text-muted-foreground tabular-nums @max-[640px]:justify-end">
                  {counts.map((c) => (
                    <span key={c.key} className="whitespace-nowrap">
                      {c.text}
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
            <span className="grid flex-none grid-cols-10 gap-[3px]">
              {s.tiers.map((kind, i) => (kind ? <Cell key={kind.key} kind={kind} tier={i + 1} names={names} /> : <i key={i} />))}
            </span>
          </div>
        );
      })}
    </div>
  );
}
