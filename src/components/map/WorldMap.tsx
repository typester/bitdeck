import { House, Layers as LayersIcon, LocateFixed, Minus, Plus, Star, Wind } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Card, Hits } from "./Card.tsx";
import { Claims } from "./Claims.tsx";
import { Layers } from "./Layers.tsx";
import { floating, PANEL, Tool } from "./parts.tsx";
import { SavedPlaces } from "./SavedPlaces.tsx";
import { Busy } from "#components/Busy.tsx";
import { VoyageCard } from "#components/sail/VoyageCard.tsx";
import { useWatched } from "#lib/watched.ts";
import { cn } from "#lib/utils.ts";
import { useSlow } from "#lib/wait.ts";
import { nameOf, offered, placesIn, placesOf, type Saved } from "#map/saved.ts";
import { change, settings } from "#map/settings.ts";
import { awayAt } from "#map/status.ts";
import { getMap } from "#map/view.ts";
import { sailing } from "#sail/sailing.ts";

const SMALL = "pointer-events-none absolute rounded-[10px] bg-[#101418cc] text-white font-extrabold";
const FEW = 4;
/** Under this a panel leaves too little of the map to see a place beside it. */
const wide = matchMedia("(min-width: 900px)");
const useWide = () =>
  useSyncExternalStore(
    (l) => (wide.addEventListener("change", l), () => wide.removeEventListener("change", l)),
    () => wide.matches,
  );

/** What the mouse is over, by it, and its coordinates in the corner. */
function Pointed() {
  const p = useWatched(getMap().pointed);
  if (!p) return null;
  return (
    <>
      {p.hits.length ? (
        <div className="pointer-events-none absolute z-10 w-max max-w-[260px] rounded-[12px] bg-card px-2.5 py-2 text-card-foreground shadow-[0_3px_14px_rgb(0_0_0/0.3)]" style={{ left: p.x + 16, top: p.y + 14 }}>
          <Hits hits={p.hits.slice(0, FEW)} more={Math.max(0, p.hits.length - FEW)} />
        </div>
      ) : null}
      <div className={cn(SMALL, "bottom-3 left-3 px-2 py-1 text-[12.5px] leading-4 tabular-nums")}>
        {Math.round(p.n)}, {Math.round(p.e)}
      </div>
    </>
  );
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** How large a tile is, and beside it what the site has to say. */
function Corner({ covered, children }: { covered: number; children: ReactNode }) {
  const { camera } = getMap();
  const scale = useSyncExternalStore(camera.subscribe, () => camera.get().scale);
  const tiles = STEPS.find((s) => s * scale >= 60) ?? STEPS.at(-1)!;
  return (
    <div className="pointer-events-none absolute bottom-3 flex items-end gap-2" style={{ right: 12 + covered }}>
      {children ? <div className={cn(SMALL, "pointer-events-auto static px-2 py-1 text-[12px] leading-4 whitespace-nowrap")}>{children}</div> : null}
      <div className={cn(SMALL, "static px-2 pt-1 pb-[7px] text-center text-[12px] leading-4 whitespace-nowrap")}>
        {tiles.toLocaleString("en-US")} {tiles === 1 ? "tile" : "tiles"}
        <div className="mx-auto mt-0.5 h-[5px] border-x-2 border-b-2 border-white" style={{ width: tiles * scale }} />
      </div>
    </div>
  );
}

/** The kinds that are not everywhere they grow, while a square is drawn for them. */
function Near() {
  const map = getMap();
  const { square, kinds } = useWatched(map.live.near);
  const names = useWatched(map.kinds)?.names.resources;
  if (!square || !names) return null;
  const more = kinds.length > 2 ? ` +${kinds.length - 2}` : "";
  return (
    <div className={cn(SMALL, "static px-2.5 py-1.5 text-[12.5px] leading-4")}>
      Only inside the dashed square: {kinds.slice(0, 2).map((k) => names.get(k)).join(", ")}
      {more}
    </div>
  );
}

function Note({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <div data-note className={cn(floating, "flex h-9 items-center gap-2.5 rounded-[12px] px-3.5 text-[13.5px] font-extrabold")}>
      {children}
      {busy ? <Busy className="text-primary" /> : null}
    </div>
  );
}

/** Whom the map is to go along with, until it can; and that they are signed out, which is why nothing moves. */
function Following() {
  const map = getMap();
  const { follow, tracked, seen } = useWatched(settings);
  const me = useWatched(map.me);
  const people = useWatched(map.live.people);
  const link = useWatched(map.live.info);
  const voyage = useWatched(sailing.voyage);
  const name = follow === null ? undefined : (me?.id === follow ? me : tracked.find((t) => t.id === follow))?.name;
  const w = follow === null ? undefined : people.get(follow);
  const sought = !!name && (!w || w.online === null || w.sought);
  const slow = useSlow(sought);
  // A voyage from the character says so itself.
  if (!name || (sought && follow === me?.id && voyage && !voyage.quiet && !voyage.from && !voyage.way)) return null;
  if (sought) return <Note busy>{link?.status === "offline" ? "No answer from the relays, still trying" : `${slow ? "Still finding" : "Finding"} ${name}`}</Note>;
  const placed = awayAt(w, seen[follow!] ?? null) !== null;
  return w!.online && placed ? null : <Note>{`${name} is ${w!.online ? "online" : "offline"}${placed ? "" : ", place not known"}`}</Note>;
}

/** The map itself still to come. */
function Loading() {
  const { ground } = useWatched(getMap().without);
  return ground === "no" ? null : <Note busy>{ground === "failed" ? "The map did not load, trying again" : "Loading the map"}</Note>;
}

interface Props {
  /** Beside the scale. */
  corner?: ReactNode;
  /** Among what the map has to say in its corner. */
  notes?: ReactNode;
  /** More rows of players on the list. */
  players?: ReactNode;
}

/** The map with all that belongs to it, on whichever site's page. */
export function WorldMap({ corner, notes, players }: Props) {
  const map = getMap();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<"layers" | "claims" | "saved" | null>(null);
  /** How much of the map a panel covers from the right, where that leaves enough of it. */
  const covered = useWide() && open ? PANEL : 0;
  const me = useWatched(map.me);
  const { follow, wind } = useWatched(settings);
  const without = useWatched(map.without);
  useEffect(() => map.attach(box.current!), [map]);
  useEffect(() => map.cover(covered), [map, covered]);
  useEffect(() => {
    // Copied in the game and pasted anywhere on the map.
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const places = placesIn(e.clipboardData?.getData("text") ?? "");
      if (places.length) openPlaces(places);
    };
    addEventListener("paste", paste);
    return () => removeEventListener("paste", paste);
  });
  useEffect(() => {
    // A link of this page with places in it, opened anew or in a page that is open already.
    const link = () => {
      const places = placesOf(location.hash);
      if (places.length) openPlaces(places);
    };
    // It has done its work once its places are kept or let go.
    const stop = offered.subscribe(() => {
      if (!offered.get().length && placesOf(location.hash).length) history.replaceState(null, "", location.pathname + location.search);
    });
    link();
    addEventListener("hashchange", link);
    return () => {
      removeEventListener("hashchange", link);
      stop();
    };
  }, []);
  useEffect(() => {
    // The card first, then the panel.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (map.pin.get()) map.close();
      else flip(null);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const flip = (panel: "layers" | "claims" | "saved" | null) => setOpen(open === panel ? null : panel);
  /** Places from a link or copied in the game: where a voyage starts, if that is what is asked for. */
  function openPlaces(places: Saved[]) {
    if (sailing.picking.get() && places.length === 1) return sailing.sailFrom({ e: places[0].e, n: places[0].n, name: nameOf(places[0]) });
    if (places.length > 1) {
      setOpen("saved");
      map.cover(wide.matches ? PANEL : 0);
    } else if (!wide.matches) setOpen(null);
    map.open(places);
  }
  function go(e: number, n: number) {
    if (!wide.matches) flip(null);
    map.show(e, n);
  }
  function sail(p: Saved) {
    if (!wide.matches) flip(null);
    sailing.sailTo({ e: p.e, n: p.n, name: nameOf(p) });
  }
  return (
    <main ref={box} className="relative min-h-0 flex-1 overflow-hidden bg-[#1b3550] select-none">
      {map.drawable ? null : <div className="absolute inset-0 grid place-items-center p-6 text-center text-[15px] font-extrabold text-white">This browser has no WebGL 2 to draw the map with</div>}
      <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-w-[calc(100%-90px)] flex-col items-start gap-2.5 max-sm:max-w-[calc(100%-76px)]">
        {open && !covered ? null : <VoyageCard />}
        {map.drawable ? <Loading /> : null}
        <Following />
        <Near />
        {notes}
      </div>
      <Pointed />
      <Card />
      {open && !covered ? null : <Corner covered={covered}>{corner}</Corner>}
      <div className="pointer-events-none absolute top-3 right-3 bottom-3 z-20 flex items-start gap-2.5 *:pointer-events-auto">
        {open === "layers" ? <Layers players={players} onClose={() => flip(null)} /> : null}
        {open === "claims" ? <Claims onPick={go} onClose={() => flip(null)} /> : null}
        {open === "saved" ? <SavedPlaces onOpen={openPlaces} onGo={(p) => go(p.e, p.n)} onSail={sail} onClose={() => flip(null)} /> : null}
        <div className="flex flex-col gap-2.5">
          <div className={cn(floating, "flex flex-col")}>
            <Tool icon={LayersIcon} label="On the map" on={open === "layers"} onClick={() => flip("layers")} />
            <Tool icon={House} label="Claims" on={open === "claims"} onClick={() => flip("claims")} />
            <Tool icon={Star} label="Saved places" on={open === "saved"} onClick={() => flip("saved")} />
            {me ? <Tool icon={LocateFixed} label="Follow me" on={follow === me.id} onClick={() => change({ follow: follow === me.id ? null : me.id })} /> : null}
            <Tool icon={Wind} label="Wind" on={wind} busy={wind && without.wind === "busy"} onClick={() => change({ wind: !wind })} />
          </div>
          <div className={cn(floating, "flex flex-col")}>
            <Tool icon={Plus} label="Zoom in" onClick={() => map.zoom(1.6)} />
            <Tool icon={Minus} label="Zoom out" onClick={() => map.zoom(1 / 1.6)} />
          </div>
        </div>
      </div>
    </main>
  );
}
