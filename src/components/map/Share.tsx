import { Check, Minus } from "lucide-react";
import { useState } from "react";
import { Section } from "./parts.tsx";
import { cn } from "#lib/utils.ts";
import { useWatched } from "#lib/watched.ts";
import { keyOf, linkTo, nameOf, saved, type Saved } from "#map/saved.ts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface ChoiceProps {
  name: string;
  about?: string;
  /** Mixed where it stands for several, and only some are chosen. */
  on: boolean | "mixed";
  onClick: () => void;
}

function Choice({ name, about, on, onClick }: ChoiceProps) {
  const Mark = on === "mixed" ? Minus : Check;
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onClick} className={cn("flex min-h-10 w-full items-center gap-2.5 rounded-[10px] px-2 py-1 text-left hover:bg-soft", FOCUS)}>
      <span className={cn("grid size-[19px] flex-none place-items-center rounded-[6px] border-2", on ? "border-primary bg-primary text-primary-foreground" : "border-faint")}>
        {on ? <Mark className="size-3" strokeWidth={4.5} /> : null}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13.5px] font-extrabold">{name}</span>
      {about ? <span className="flex-none text-[12px] font-bold text-muted-foreground tabular-nums">{about}</span> : null}
    </button>
  );
}

/** Which of the places kept go into a link. `places`: those the search has left; one chosen stays so while another is looked for. */
export function Share({ places, onDone }: { places: Saved[]; onDone: () => void }) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const go = useWatched(saved).filter((p) => chosen.has(keyOf(p)));
  const here = places.filter((p) => chosen.has(keyOf(p))).length;

  function set(which: Saved[], on: boolean) {
    const next = new Set(chosen);
    for (const p of which) next[on ? "add" : "delete"](keyOf(p));
    setChosen(next);
  }
  const copy = () => navigator.clipboard.writeText(linkTo(go)).then(() => (setCopied(true), setTimeout(onDone, 1200)));

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <Section title="Which to share">
          {places.length > 1 ? <Choice name="All" on={here === places.length || (here > 0 && "mixed")} onClick={() => set(places, here < places.length)} /> : null}
          {places.map((p) => (
            <Choice key={keyOf(p)} name={nameOf(p)} about={p.name && `${p.n}, ${p.e}`} on={chosen.has(keyOf(p))} onClick={() => set([p], !chosen.has(keyOf(p)))} />
          ))}
          {places.length ? null : <div className="px-1.5 py-2 text-[13.5px] font-extrabold text-muted-foreground">None</div>}
        </Section>
      </div>
      <div className="flex flex-none items-center gap-2 border-t-[1.5px] border-border p-2.5">
        <button
          type="button"
          disabled={!go.length}
          onClick={() => void copy()}
          className={cn("h-9 flex-1 rounded-[11px] bg-primary text-[13.5px] font-extrabold text-primary-foreground hover:brightness-105 disabled:bg-soft disabled:text-faint", FOCUS)}
        >
          {copied ? "Copied" : `Copy a link${go.length ? ` to ${go.length} place${go.length > 1 ? "s" : ""}` : ""}`}
        </button>
        <button type="button" onClick={onDone} className={cn("h-9 flex-none rounded-[11px] px-3 text-[13.5px] font-extrabold text-muted-foreground hover:bg-soft hover:text-foreground", FOCUS)}>
          Cancel
        </button>
      </div>
    </>
  );
}
