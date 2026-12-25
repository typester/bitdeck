import { ClipboardPaste, Eye, EyeOff, GripVertical, Link, Pencil, Sailboat, Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { BoatIcon, StarIcon } from "./icons.tsx";
import { Panel, Section, Small } from "./parts.tsx";
import { Share } from "./Share.tsx";
import { useMoving } from "#lib/useMoving.ts";
import { cn } from "#lib/utils.ts";
import { useWatched } from "#lib/watched.ts";
import { whereTo } from "#map/hex.ts";
import { forget, keeper, keyOf, LONGEST, move, nameOf, offered, placesIn, putBack, same, save, saveAll, saved, type Saved } from "#map/saved.ts";
import { change, settings } from "#map/settings.ts";
import { getMap } from "#map/view.ts";
import { sailing } from "#sail/sailing.ts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface NameInputProps {
  name: string;
  label: string;
  onType?: (name: string) => void;
  onDone: (name: string | null) => void;
}

/** A name being written: Enter or leaving the field keeps it, Escape does not. */
export function NameInput({ name, label, onType, onDone }: NameInputProps) {
  const [typed, setTyped] = useState(name);
  return (
    <input
      autoFocus
      value={typed}
      maxLength={LONGEST}
      onFocus={(e) => e.target.select()}
      onChange={(e) => (setTyped(e.target.value), onType?.(e.target.value))}
      onKeyDown={(e) => {
        // Safari has the Enter that ends a composition come after it, as key 229.
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") onDone(typed.trim());
        else if (e.key === "Escape") {
          e.preventDefault();
          onDone(null);
        }
      }}
      onBlur={() => onDone(typed.trim())}
      aria-label={label}
      placeholder="Name (optional)"
      autoComplete="off"
      spellCheck={false}
      className="h-8 w-full min-w-0 rounded-[9px] bg-soft px-2.5 text-[14px] font-extrabold outline-none placeholder:font-bold placeholder:text-faint focus:shadow-[inset_0_0_0_1.5px_var(--ring)]"
    />
  );
}

interface PlaceProps {
  place: Saved;
  lead: ReactNode;
  own?: boolean;
  onGo: (p: Saved) => void;
  onSail: (p: Saved) => void;
}

function Place({ place, lead, own = false, onGo, onSail }: PlaceProps) {
  const { at: mine } = useWatched(getMap().mine);
  const [naming, setNaming] = useState(false);
  const about = [place.name && `${place.n}, ${place.e}`, mine && whereTo(...mine, place.e, place.n)].filter(Boolean).join(" · ");
  return (
    <div className="flex min-h-11 w-full items-center gap-1 rounded-[10px] bg-card px-1 hover:bg-soft">
      {lead}
      {naming ? (
        <NameInput name={place.name} label="Name" onDone={(name) => (setNaming(false), name !== null && save({ ...place, name }))} />
      ) : (
        <button type="button" onClick={() => onGo(place)} className={cn("min-w-0 flex-1 rounded-[8px] px-0.5 py-1 text-left", FOCUS)}>
          <span className="block truncate text-[13.5px] leading-[18px] font-extrabold">{nameOf(place)}</span>
          {about ? <span className="block truncate text-[12px] leading-[15px] font-bold text-muted-foreground tabular-nums">{about}</span> : null}
        </button>
      )}
      {naming ? null : (
        <>
          {own ? <Small icon={Pencil} label={`Rename ${nameOf(place)}`} onClick={() => setNaming(true)} faint /> : null}
          <Small icon={Sailboat} label="Sail here" tip onClick={() => onSail(place)} />
        </>
      )}
    </div>
  );
}

interface SavedPlacesProps {
  onOpen: (places: Saved[]) => void;
  onGo: (p: Saved) => void;
  onSail: (p: Saved) => void;
  onClose: () => void;
}

/** The places kept, those a link brought, and a field that takes a name or a place copied in the game. */
export function SavedPlaces({ onOpen, onGo, onSail, onClose }: SavedPlacesProps) {
  const all = useWatched(saved);
  const brought = useWatched(offered);
  const { saved: shown } = useWatched(settings);
  const bound = useWatched(sailing.bound);
  const [typed, setTyped] = useState("");
  const [sharing, setSharing] = useState(false);
  const [gone, setGone] = useState<{ place: Saved; at: number } | null>(null);
  /** Why nothing opened. */
  const [refused, setRefused] = useState("");
  const { held, row } = useMoving(move);

  const there = placesIn(typed);
  const words = there.length ? [] : typed.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((p) => words.every((w) => p.name.toLowerCase().includes(w)));
  const order = held ? held.order.flatMap((key) => all.filter((p) => keyOf(p) === key)) : found;

  function open(text: string) {
    const places = placesIn(text);
    setRefused(places.length ? "" : "No place in that");
    if (!places.length) return;
    setTyped("");
    onOpen(places);
  }
  const paste = () => navigator.clipboard.readText().then(open, () => setRefused("Not allowed to read the clipboard"));
  const drop = (place: Saved) => (setGone({ place, at: all.indexOf(place) }), forget(place));

  return (
    <Panel title={<h2 className="pl-1.5 text-[15px] font-black">Saved places</h2>} onClose={onClose}>
      <div className="flex-none px-2.5 pb-2">
        <label className="flex h-9 items-center gap-2 rounded-[11px] bg-soft pr-1 pl-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--ring)]">
          <Search className="size-4 flex-none text-faint" strokeWidth={2.4} />
          <input
            autoFocus={matchMedia("(pointer: fine)").matches}
            value={typed}
            onChange={(e) => (setTyped(e.target.value), setRefused(""))}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (!placesIn(text).length) return;
              e.preventDefault();
              open(text);
            }}
            onKeyDown={(e) => e.key === "Enter" && there.length > 0 && open(typed)}
            aria-label="A name, or a place copied in the game"
            placeholder="Search, or paste a place"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[14px] font-bold outline-none placeholder:text-faint"
          />
          <Small icon={ClipboardPaste} label="Paste a place copied in the game" tip onClick={() => void paste()} />
        </label>
        {refused ? <div className="px-1.5 pt-1.5 text-[12.5px] font-extrabold text-bad">{refused}</div> : null}
      </div>
      {sharing && all.length ? (
        <Share places={found} onDone={() => setSharing(false)} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {there.map((p) => (
            <Place key={`typed ${keyOf(p)}`} place={p} lead={<Slot><StarIcon kept={false} /></Slot>} onGo={() => open(typed)} onSail={onSail} />
          ))}
          {brought.length ? (
            <Section
              title={`Not saved yet · ${brought.length}`}
              side={
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => saveAll(brought)} className={cn("h-7 rounded-[9px] bg-primary px-2.5 text-[12.5px] font-extrabold text-primary-foreground hover:brightness-105", FOCUS)}>
                    Save all
                  </button>
                  <Small icon={X} label="Let them go" onClick={() => offered.set([])} />
                </span>
              }
            >
              {brought.map((p) => (
                <Place key={keyOf(p)} place={p} lead={<Keep of={p} />} onGo={onGo} onSail={onSail} />
              ))}
            </Section>
          ) : null}
          {all.length ? (
            <Section
              title={`Saved · ${all.length}`}
              side={
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => setSharing(true)} className={cn("flex h-7 items-center gap-1.5 rounded-[9px] bg-soft px-2.5 text-[12.5px] font-extrabold text-foreground hover:bg-track", FOCUS)}>
                    <Link className="size-3.5" strokeWidth={2.6} />
                    Share
                  </button>
                  <Small icon={shown ? Eye : EyeOff} label="Show them on the map" on={shown} tip onClick={() => change({ saved: !shown })} />
                </span>
              }
            >
              <div {...(keeper.ordered ? row : {})} className="relative flex flex-wrap gap-0">
                {order.map((p) => (
                  <div key={keyOf(p)} data-key={keyOf(p)} className={cn("group/row flex w-full items-center rounded-[10px]", keyOf(p) === held?.key && "z-10 shadow-lg")}>
                    {keeper.ordered ? <GripVertical className="size-3.5 flex-none cursor-grab text-faint opacity-50 group-hover/row:opacity-100" strokeWidth={2.4} /> : null}
                    <div className="min-w-0 flex-1">
                      <Place place={p} lead={<Slot>{bound && same(bound, p) ? <BoatIcon /> : <StarIcon />}</Slot>} own onGo={onGo} onSail={onSail} />
                    </div>
                    {p.fixed ? null : <Small icon={X} label={`Remove ${nameOf(p)}`} onClick={() => drop(p)} faint />}
                  </div>
                ))}
              </div>
              {found.length ? null : <div className="px-1.5 py-2 text-[13.5px] font-extrabold text-muted-foreground">None</div>}
            </Section>
          ) : brought.length || there.length ? null : (
            <div className="px-1.5 py-2 text-[13px] leading-[18px] font-bold text-muted-foreground">Click a place on the map and then its star, or paste one copied in the game: Copy Coordinates Hyperlink.</div>
          )}
          {gone ? (
            <div className="mt-1 flex items-center justify-between rounded-[10px] bg-soft px-2.5 py-1.5 text-[13px] font-bold text-muted-foreground">
              <span className="min-w-0 truncate">Removed {nameOf(gone.place)}</span>
              <button type="button" onClick={() => (putBack(gone.place, gone.at), setGone(null))} className={cn("flex-none rounded-[8px] px-2 py-0.5 font-extrabold text-accent-foreground hover:bg-accent", FOCUS)}>
                Undo
              </button>
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

const Slot = ({ children }: { children: ReactNode }) => <span className="grid size-7 flex-none place-items-center">{children}</span>;

const Keep = ({ of }: { of: Saved }) => (
  <button type="button" aria-label={`Save ${nameOf(of)}`} onClick={() => save(of)} className={cn("grid size-7 flex-none place-items-center rounded-[9px] hover:bg-track", FOCUS)}>
    <StarIcon kept={false} />
  </button>
);
