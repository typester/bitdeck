import { useState, type KeyboardEvent } from "react";
import { useNameSuggestions } from "#data/names.ts";
import { lookUp } from "#data/players.ts";
import { cn } from "#lib/utils.ts";

interface Props {
  label: string;
  /** The names not to offer. */
  without: string[];
  onPick: (player: { id: string; identity: string; name: string }) => void;
  onDone: () => void;
}

/** A player by name, offered from the second letter on. */
export function NameField({ label, without, onPick, onDone }: Props) {
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const found = useNameSuggestions(typed, without);

  async function take(name: string) {
    setRefused(null);
    try {
      const held = await lookUp(name);
      if (!held) return setRefused("Not found");
      onPick({ id: held.entityId, identity: held.identity, name: held.name });
      onDone();
    } catch {
      setRefused("No answer");
    }
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onDone();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % (found.length || 1));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      const name = found[at] ?? typed.trim();
      if (name) void take(name);
    }
  }

  return (
    <div className="mb-1 rounded-[12px] bg-soft p-1">
      <input
        autoFocus
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setAt(0);
          setRefused(null);
        }}
        onKeyDown={key}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        spellCheck={false}
        className="h-8 w-full rounded-[9px] bg-card px-2.5 text-[14px] font-bold outline-none placeholder:text-faint focus:shadow-[inset_0_0_0_1.5px_var(--ring)]"
      />
      {found.map((name, i) => (
        <button
          key={name}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => setAt(i)}
          onClick={() => void take(name)}
          className={cn("mt-0.5 block h-8 w-full truncate rounded-[9px] px-2.5 text-left text-[13.5px] font-extrabold outline-none", i === at && "bg-accent text-accent-foreground")}
        >
          {name}
        </button>
      ))}
      {refused ? <div className="px-2.5 py-1 text-[13px] font-extrabold text-bad">{refused}</div> : null}
    </div>
  );
}
