import { Check, Copy, Crosshair, RotateCw, Sailboat, Star, Trash2, UserPlus, X, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { HitIcon, StarIcon } from "./icons.tsx";
import { floating, Small } from "./parts.tsx";
import { NameInput } from "./SavedPlaces.tsx";
import { useWatched } from "#lib/watched.ts";
import { useTask, waiting } from "#lib/wait.ts";
import { lookUp } from "#data/players.ts";
import { count } from "#format.ts";
import { cn } from "#lib/utils.ts";
import { whereTo } from "#map/hex.ts";
import type { Hit, Pin } from "#map/hits.ts";
import { STAR } from "#map/look.ts";
import { forget, offered, same, save, saved } from "#map/saved.ts";
import { change, settings, track } from "#map/settings.ts";
import { canWarp } from "#map/spots.ts";
import { endOf, getMap } from "#map/view.ts";
import { energy } from "#map/warp.ts";
import { sailing } from "#sail/sailing.ts";

/** The game's own link to a place, north first: clicked in the game it opens the place. */
const linkTo = (e: number, n: number) => `(coord=${Math.round(n)},${Math.round(e)})`;

/** What there is to say of each: what a market holds, whether its stone can be warped to and what that takes. */
function useNotes(hits: Hit[]): (hit: Hit) => string[] {
  const map = getMap();
  const known = useWatched(map.live.known);
  const orders = useWatched(map.live.orders);
  const places = useWatched(map.live.places);
  const { at: mine, region } = useWatched(map.mine);
  const me = useWatched(map.me);
  const told = new Set(hits.map((h) => h.stone?.claim));
  return (h) => {
    const notes = h.note ? [h.note] : [];
    const held = h.place && orders.get(h.place.id);
    if (held) notes.push(`${count(held.sell)} sell · ${count(held.buy)} buy`);
    // A claim's stone may stand too far from its middle to be here itself.
    const own = h.place && !told.has(h.place.id) ? places.get(h.region!)?.stones.find((s) => s.claim === h.place!.id) : undefined;
    const stone = h.stone ?? own;
    if (!stone) return notes;
    const far = h.region !== region ? " with an empty bag" : "";
    if (!stone.receives) notes.push("Departure only");
    // What a claim's stone takes is a character's to know.
    else if (!me) notes.push("Waystone");
    else if (!canWarp(stone, known)) notes.push("Stand on its claim once to warp");
    else notes.push(mine ? `Warp: ${energy(mine, stone)} energy${far}` : "Warp");
    return notes;
  };
}

export function Hits({ hits, more, full = false }: { hits: Hit[]; more: number; full?: boolean }) {
  const map = getMap();
  const notes = useNotes(hits);
  const { tracked, follow } = useWatched(settings);
  const me = useWatched(map.me);
  const watched = (id: string) => id === me?.id || tracked.some((t) => t.id === id && t.shown);

  return (
    <ul className="flex flex-col gap-[5px]">
      {hits.map((h, i) => (
        <li key={i} className="flex min-w-0 items-start gap-2 text-[13.5px] leading-[18px] font-extrabold">
          <HitIcon icon={h.icon} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">
              {h.person && h.person === me?.id ? `${h.name} (you)` : h.name}
              {h.count > 1 ? <span className="text-muted-foreground tabular-nums"> ×{h.count}</span> : null}
            </span>
            {notes(h).map((n) => (
              <span key={n} className="block text-[12.5px] leading-4 font-bold text-muted-foreground">
                {n}
              </span>
            ))}
          </span>
          {full && h.person ? (
            <span className="-my-[5px]">
              {watched(h.person) ? (
                <Small icon={Crosshair} label={`Follow ${h.name}`} tip on={follow === h.person} onClick={() => change({ follow: follow === h.person ? null : h.person! })} />
              ) : (
                <Track name={h.name} />
              )}
            </span>
          ) : null}
        </li>
      ))}
      {more ? <li className="pl-[26px] text-[12.5px] font-bold text-muted-foreground">+{more} more</li> : null}
    </ul>
  );
}

function Track({ name }: { name: string }) {
  const { wait, run } = useTask(true);
  const [busy, failed] = [waiting(wait), wait === "failed"];
  const find = async () => (await lookUp(name)) ?? Promise.reject(new Error("no such name"));
  const add = () => run(find, (p) => track({ id: p.entityId, identity: p.identity, name }));
  return (
    <span className="flex items-center">
      {failed ? <span className="text-[12.5px] text-bad">No answer</span> : null}
      <Small icon={failed ? RotateCw : UserPlus} label={busy ? `Looking for ${name}` : failed ? "Try again" : `Track ${name}`} tip busy={busy} onClick={add} />
    </span>
  );
}

function CopyLink({ e, n }: { e: number; n: number }) {
  const [copied, setCopied] = useState(false);
  return <Small icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy"} tip onClick={() => void navigator.clipboard.writeText(linkTo(e, n)).then(() => setCopied(true))} />;
}

const GoldStar = ((props) => <Star {...props} fill={STAR.fill} stroke={STAR.edge} />) as LucideIcon;

/** The place clicked and what is there, beside it as the map moves. */
export function Card() {
  const pin = useWatched(getMap().pin);
  return pin ? <Opened key={`${pin.e} ${pin.n}`} pin={pin} /> : null;
}

function Opened({ pin }: { pin: Pin }) {
  const map = getMap();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const card = box.current!;
      const [x, y] = map.screen(pin.e, pin.n);
      const { clientWidth, clientHeight: h } = card.offsetParent!;
      const w = clientWidth - map.covered;
      const [cw, ch] = [card.offsetWidth, card.offsetHeight];
      const left = x + 20 + cw < w ? x + 20 : x - 20 - cw;
      const inside = (at: number, long: number, room: number) => Math.round(Math.min(Math.max(at, 8), Math.max(room - long - 8, 8)));
      card.style.transform = `translate(${inside(left, cw, w)}px, ${inside(y - ch / 2, ch, h)}px)`;
      card.style.visibility = x < -40 || y < -40 || x > clientWidth + 40 || y > h + 40 ? "hidden" : "visible";
    };
    place();
    map.onMove = place;
    return () => {
      map.onMove = null;
    };
  }, [map, pin]);

  const { at: mine } = useWatched(map.mine);
  /** The name there was when another began to be written. */
  const [before, setBefore] = useState<string | null>(null);
  const place = { e: Math.round(pin.e), n: Math.round(pin.n) };
  const kept = useWatched(saved).find((p) => same(p, place));
  const brought = useWatched(offered).find((p) => same(p, place));
  const naming = kept && before !== null;
  const heading = naming ? "" : kept?.name || brought?.name;
  const hits = pin.hits.filter((h) => h.what !== "star" || !same(h, place));
  /** What a name begins with: what is there, but nobody who happens to be. */
  function called(): string {
    const there = pin.hits.filter((h) => h.what !== "star" && h.what !== "person");
    return kept?.name ?? brought?.name ?? (there.length ? endOf(pin.e, pin.n, there).name : "");
  }
  const call = (name: string) => save({ ...place, name });
  /** Kept at once, as a browser keeps a bookmark; the name can be written after. */
  function star() {
    const name = called();
    if (!kept) call(name);
    setBefore(naming ? before : name);
  }
  const sail = () => {
    const end = endOf(pin.e, pin.n, pin.hits);
    sailing.sailTo({ ...end, name: kept?.name || end.name });
    map.close();
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Place"
      // A button pressed while a name is written leaves the field as it is, or the card would move from under the pointer.
      onMouseDown={(e) => (e.target as Element).closest("button") && e.preventDefault()}
      className={cn(floating, "invisible absolute top-0 left-0 z-10 w-[268px] max-w-[calc(100%-16px)] p-3")}
    >
      {heading ? (
        <h2 className="mb-0.5 flex items-center gap-1.5 text-[16px] leading-[21px] font-black">
          <StarIcon kept={!!kept} size={17} />
          <span className="min-w-0 truncate">{heading}</span>
        </h2>
      ) : null}
      <div className="flex items-center gap-1">
        <span className={cn("tabular-nums", heading ? "text-[13.5px] font-extrabold text-muted-foreground" : "text-[15px] font-black")}>
          {Math.round(pin.n)}, {Math.round(pin.e)}
        </span>
        <CopyLink e={pin.e} n={pin.n} />
        <Small icon={kept ? GoldStar : Star} label={kept ? "Saved" : "Save this place"} tip onClick={star} />
        <span className="ml-auto">
          <Small icon={X} label="Close" onClick={() => map.close()} />
        </span>
      </div>
      {naming ? (
        <div className="mt-1.5 mb-2 flex items-center gap-1">
          <NameInput name={before} label="A name for this place" onType={call} onDone={(name) => (call(name ?? before), setBefore(null))} />
          {kept.fixed ? null : <Small icon={Trash2} label="Remove it" tip onClick={() => (forget(kept), setBefore(null))} />}
        </div>
      ) : null}
      {mine ? <div className="mb-2 text-[12.5px] font-bold text-muted-foreground">{whereTo(...mine, pin.e, pin.n)} of you</div> : null}
      {hits.length ? <Hits hits={hits} more={pin.more} full /> : null}
      <button
        type="button"
        onClick={sail}
        className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-[11px] bg-accent text-[13.5px] font-extrabold text-accent-foreground outline-none hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Sailboat className="size-4" strokeWidth={2.4} />
        Sail here
      </button>
    </div>
  );
}
