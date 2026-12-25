import { Autocomplete } from "@base-ui/react/autocomplete";
import { Columns3, GripVertical, Plus, Rows3, X } from "lucide-react";
import { useRef, useState } from "react";
import { Busy } from "#components/Busy.tsx";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "#components/ui/select.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip.tsx";
import { getRace } from "#race/board.ts";
import type { PlayerChip } from "#race/ranking.ts";
import { readyNames, useNames } from "#data/names.ts";
import { waiting } from "#lib/wait.ts";
import type { Skill } from "#race/descs.ts";
import { WINDOWS, type WindowMinutes } from "#race/rate.ts";
import { cn } from "#lib/utils.ts";
import { updateSettings, useSettings, type Layout } from "#settings.ts";
import { skillColor } from "#skillColors.ts";
import { MAX_PLAYERS, TOTAL_LEVEL, TOTAL_XP } from "#race/address.ts";

export const label = "text-[11.5px] font-black tracking-[0.06em] text-faint uppercase";

const TOTALS = [
  { value: String(TOTAL_XP), label: "Total XP" },
  { value: String(TOTAL_LEVEL), label: "Total level" },
];

function Swatch({ color }: { color: string }) {
  return <i className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />;
}

export function SkillPicker({
  index,
  skills,
  skill,
  showLabel = false,
}: {
  index: number;
  skills: Skill[];
  skill: number | null;
  showLabel?: boolean;
}) {
  // Base UI's Select keys its items by string: the ids go through it as text.
  const items = [...TOTALS, ...skills.map((s) => ({ value: String(s.id), label: s.name }))];
  const value = skill === null ? null : (items.find((i) => i.value === String(skill))?.value ?? null);
  const title = items.find((i) => i.value === value)?.label ?? null;
  return (
    <div className="flex items-center gap-2.5">
      {showLabel ? <span className={label}>Skill</span> : null}
      <Select value={value} items={items} onValueChange={(v) => v && getRace().setSkill(index, Number(v))}>
        <SelectTrigger className="h-10 min-w-[150px] rounded-full border-[1.5px] border-border bg-soft px-[15px] font-extrabold text-foreground data-[size=default]:h-10">
          {title ? <Swatch color={skillColor(title)} /> : null}
          <SelectValue placeholder={skills.length ? "Pick a skill" : "Loading…"} />
        </SelectTrigger>
        <SelectContent className="max-h-[60vh] rounded-2xl border-[1.5px] border-border bg-card shadow-[0_4px_0_var(--shade)] ring-0">
          {TOTALS.map((t) => (
            <SelectItem key={t.value} value={t.value} className="rounded-xl font-bold">
              <Swatch color={skillColor(t.label)} />
              {t.label}
            </SelectItem>
          ))}
          <SelectSeparator />
          {skills.map((s) => (
            <SelectItem key={s.id} value={String(s.id)} className="rounded-xl font-bold">
              <Swatch color={skillColor(s.name)} />
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function AddPlayer({
  index,
  full,
  compact,
  onBoard,
}: {
  index: number;
  full: boolean;
  compact: boolean;
  onBoard: readonly string[];
}) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | undefined>(undefined);
  const popup = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLLabelElement>(null);
  const { found, wait } = useNames(text, onBoard);
  const suggestions = found.map((p) => p.name);
  const add = (raw: string) => {
    const names = raw.split(/[\s,]+/).filter(Boolean);
    if (!names.length) return;
    const rejected = names.filter((n) => !getRace().addPlayer(index, n));
    setText("");
    setNote(rejected.length ? `Not added: ${rejected.join(", ")}` : null);
  };
  return (
    <div className="flex items-center gap-2">
      <Autocomplete.Root
        items={suggestions}
        mode="none"
        value={text}
        onValueChange={(value, details) => {
          if (details.reason === "item-press") add(value);
          else setText(value);
        }}
        onItemHighlighted={(value) => setHighlighted(value as string | undefined)}
      >
        <label
          ref={pill}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-full border-[1.5px] border-dashed border-border bg-card px-3",
            compact ? "w-[150px]" : "w-[180px]",
          )}
        >
          <Plus className="size-3.5 shrink-0 text-faint" strokeWidth={2.6} />
          <Autocomplete.Input
            // The list's hidden Dismiss button sits inside this label while open, and would name the field.
            aria-label="Add a player"
            disabled={full}
            onFocus={readyNames}
            onKeyDown={(e) => {
              // Enter on a highlighted name is the list's: it comes back as an item press.
              if ((e.key === "Enter" && highlighted === undefined) || e.key === ",") {
                e.preventDefault();
                add(text);
              }
            }}
            onBlur={(e) => {
              if (!popup.current?.contains(e.relatedTarget as Node | null)) add(text);
            }}
            placeholder={full ? `${MAX_PLAYERS} players at most` : "Add a player…"}
            spellCheck={false}
            enterKeyHint="done"
            className="min-w-0 flex-1 bg-transparent text-[13.5px] font-extrabold text-foreground outline-none placeholder:font-bold placeholder:text-faint"
          />
          {waiting(wait) ? <Busy label="Looking for names" className="text-primary" /> : null}
        </label>
        {suggestions.length ? (
          <Autocomplete.Portal>
            <Autocomplete.Positioner anchor={pill} sideOffset={6} align="start" className="z-50">
              <Autocomplete.Popup
                ref={popup}
                className="max-h-[min(var(--available-height),320px)] min-w-[max(var(--anchor-width),180px)] overflow-y-auto rounded-2xl border-[1.5px] border-border bg-card p-1 shadow-[0_4px_0_var(--shade)]"
              >
                <Autocomplete.List>
                  {(name: string) => (
                    <Autocomplete.Item
                      key={name}
                      value={name}
                      className="cursor-pointer rounded-xl px-3 py-1.5 text-[13.5px] font-extrabold text-foreground outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                    >
                      {name}
                    </Autocomplete.Item>
                  )}
                </Autocomplete.List>
              </Autocomplete.Popup>
            </Autocomplete.Positioner>
          </Autocomplete.Portal>
        ) : null}
      </Autocomplete.Root>
      {note ? <span className="text-[12.5px] font-bold text-faint">{note}</span> : null}
    </div>
  );
}

/** The field to add a player to a board; the board's rows are its players. */
export function Players({
  index,
  chips,
  full,
  compact = false,
}: {
  index: number;
  chips: PlayerChip[];
  full: boolean;
  compact?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      {compact ? null : <span className={cn(label, "mr-0.5")}>Players</span>}
      <AddPlayer index={index} full={full} compact={compact} onBoard={chips.map((c) => c.name)} />
    </div>
  );
}

/** What a board is dragged by, or moved with the arrow keys after Enter or Space. */
export function MoveBoard({ handleRef, title }: { handleRef: (element: Element | null) => void; title: string | null }) {
  const text = title ? `Move the ${title} board` : "Move this board";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            ref={handleRef}
            type="button"
            aria-label={text}
            className="-mx-1.5 grid h-10 w-7 shrink-0 cursor-grab touch-none place-items-center rounded-full text-faint transition-colors hover:bg-soft hover:text-foreground active:cursor-grabbing"
          />
        }
      >
        <GripVertical className="size-4" strokeWidth={2.4} />
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export function RemoveBoard({ index, title }: { index: number; title: string | null }) {
  const text = title ? `Remove the ${title} board` : "Remove this board";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={text}
            onClick={() => getRace().removeBoard(index)}
            className="grid size-8 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-soft hover:text-foreground"
          />
        }
      >
        <X className="size-4" strokeWidth={2.6} />
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export function WindowPicker({ value, className }: { value: WindowMinutes; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className={label}>XP/h over</span>
      <div className="inline-flex rounded-full border-[1.5px] border-border bg-soft p-[3px]">
        {WINDOWS.map((w) => (
          <button
            key={w}
            type="button"
            aria-pressed={value === w}
            onClick={() => getRace().setWindow(w)}
            className={cn(
              "h-[28px] rounded-full px-3 text-[13px] font-extrabold transition-colors",
              value === w ? "bg-card text-foreground shadow-[0_1.5px_0_var(--shade)]" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {w} min
          </button>
        ))}
      </div>
    </div>
  );
}

const LAYOUTS: { value: Layout; text: string; Icon: typeof Rows3 }[] = [
  { value: "side", text: "Side by side", Icon: Columns3 },
  { value: "wide", text: "Wide, one under another", Icon: Rows3 },
];

/** How several boards are laid out, kept in this browser. */
export function LayoutPicker({ className }: { className?: string }) {
  const layout = useSettings().layout;
  return (
    <div role="group" aria-label="Boards" className={cn("inline-flex rounded-full border-[1.5px] border-border bg-soft p-[3px]", className)}>
      {LAYOUTS.map(({ value, text, Icon }) => (
        <Tooltip key={value}>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={text}
                aria-pressed={layout === value}
                onClick={() => updateSettings({ layout: value })}
                className={cn(
                  "grid h-[28px] w-9 place-items-center rounded-full transition-colors",
                  layout === value ? "bg-card text-foreground shadow-[0_1.5px_0_var(--shade)]" : "text-muted-foreground hover:text-foreground",
                )}
              />
            }
          >
            <Icon className="size-4" strokeWidth={2.4} />
          </TooltipTrigger>
          <TooltipContent>{text}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
