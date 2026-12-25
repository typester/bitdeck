import { useEffect, useState, type KeyboardEvent } from "react";
import { Busy } from "#components/Busy.tsx";
import { readyNames, useNames, type FoundPlayer } from "#data/names.ts";
import { lookUp } from "#data/players.ts";
import { cn } from "#lib/utils.ts";
import { useTask, waiting } from "#lib/wait.ts";

interface Props {
  label: string;
  /** The names not to offer. */
  without: string[];
  onPick: (player: { id: string; identity: string; name: string }) => void;
  onDone: () => void;
}

/** A player by name, offered from the second letter on. Closed or typed on in, what was asked for before is let go of. */
export function NameField({ label, without, onPick, onDone }: Props) {
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(0);
  const [refused, setRefused] = useState(false);
  const { found, wait: offering, nobody, again } = useNames(typed, without);
  const { wait: looking, run, stop } = useTask();
  useEffect(readyNames, []);
  const wait = looking === "no" ? offering : looking;

  function take(name: string) {
    run(
      () => lookUp(name),
      (p: FoundPlayer | null) => {
        if (!p) return setRefused(true);
        onPick({ id: p.entityId, identity: p.identity, name: p.name });
        onDone();
      },
    );
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onDone();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % (found.length || 1));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      const name = found[at]?.name ?? typed.trim();
      if (name && !waiting(looking)) take(name);
    }
  }

  return (
    <div className="mb-1 rounded-[12px] bg-soft p-1">
      <div className="relative">
        <input
          autoFocus
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setAt(0);
            setRefused(false);
            stop();
          }}
          onKeyDown={key}
          aria-label={label}
          placeholder={label}
          autoComplete="off"
          spellCheck={false}
          className="h-8 w-full rounded-[9px] bg-card pr-10 pl-2.5 text-[14px] font-bold outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_1.5px_var(--ring)]"
        />
        {waiting(wait) ? <Busy label="Looking for names" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-primary" /> : null}
      </div>
      {found.map(({ name }, i) => (
        <button
          key={name}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => setAt(i)}
          onClick={() => take(name)}
          className={cn("mt-0.5 block h-8 w-full truncate rounded-[9px] px-2.5 text-left text-[13.5px] font-extrabold outline-none", i === at && "bg-accent text-accent-foreground")}
        >
          {name}
        </button>
      ))}
      {wait === "slow" ? <div className="px-2.5 py-1 text-[13px] font-bold text-muted-foreground">Slow to answer, still trying</div> : null}
      {wait === "failed" ? (
        <div role="alert" className="flex items-center justify-between py-0.5 pl-2.5 text-[13px] font-extrabold text-bad">
          No answer
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (looking === "failed" ? take(typed.trim()) : again())}
            className="h-7 rounded-[9px] px-2.5 text-foreground outline-none hover:bg-track focus-visible:ring-2 focus-visible:ring-ring"
          >
            Try again
          </button>
        </div>
      ) : null}
      {wait === "no" && (nobody || refused) ? <div className="px-2.5 py-1 text-[13px] font-extrabold text-muted-foreground">Nobody by that name</div> : null}
    </div>
  );
}
