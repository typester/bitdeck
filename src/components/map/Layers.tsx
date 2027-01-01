import { Eye, EyeOff, GripVertical, Plus, Search, X } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { BadgeIcon, Mark } from "./icons.tsx";
import { Panel, Section, Small, Switch } from "./parts.tsx";
import { Swatch } from "./Swatch.tsx";
import { Sorts } from "./Tiers.tsx";
import { Busy, Skeleton } from "#components/Busy.tsx";
import { NameField } from "#components/NameField.tsx";
import { useWatched } from "#lib/watched.ts";
import { useMoving } from "#lib/useMoving.ts";
import { count } from "#format.ts";
import { cn } from "#lib/utils.ts";
import { BADGES } from "#map/badges.ts";
import { regionName } from "#map/ground.ts";
import { finder, type Kind, type Kinds } from "#map/kinds.ts";
import type { PlaceKind } from "#map/messages.ts";
import { change, drop, move, recolour, retrack, settings, toggle, track, untrack } from "#map/settings.ts";
import { statusOf } from "#map/status.ts";
import { CLOSE, getMap } from "#map/view.ts";

interface RowProps {
  lead: ReactNode;
  name: ReactNode;
  /** What the buttons are said to be for. */
  of: string;
  side?: ReactNode;
  below?: ReactNode;
  shown?: boolean;
  onShow?: () => void;
  onDrop?: () => void;
}

export function Row({ lead, name, of, side, below, shown, onShow, onDrop }: RowProps) {
  return (
    <div className="flex min-h-9 items-center gap-1 rounded-[10px] px-1 hover:bg-soft">
      {lead}
      <span className={cn("min-w-0 flex-1 px-0.5 py-1", shown === false && "text-muted-foreground")}>
        <span className="block truncate text-[13.5px] leading-[18px] font-extrabold">{name}</span>
        {below ? <span className="block text-[12px] leading-[15px] font-bold text-muted-foreground">{below}</span> : null}
      </span>
      {side ? <span className="flex-none px-0.5 text-[12.5px] font-bold text-muted-foreground tabular-nums">{side}</span> : null}
      {onDrop ? <Small icon={X} label={`Remove ${of}`} onClick={onDrop} faint /> : null}
      {onShow ? <Small icon={shown ? Eye : EyeOff} label={`Show ${of}`} on={shown} onClick={onShow} /> : null}
    </div>
  );
}

/** How many there are, as far as they are here; the rest is on its way while `busy`. */
function Count({ of, busy }: { of: number; busy: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      {busy && !of ? null : count(of)}
      {busy ? <Busy label="Counting" className="text-primary" /> : null}
    </span>
  );
}

const Slot = ({ children }: { children: ReactNode }) => <span className="grid size-7 flex-none place-items-center">{children}</span>;

/** A character's name: a click goes to them and stays with them, another lets go. */
export function Followed({ id, name }: { id: string; name: string }) {
  const { follow } = useWatched(settings);
  const on = follow === id;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => change({ follow: on ? null : id })}
      className={cn("max-w-full truncate rounded-[6px] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", on && "text-accent-foreground")}
    >
      {name}
    </button>
  );
}

/** How a character watched is, in words, or that it is not known yet. */
function useStatus(): (id: string) => ReactNode {
  const map = getMap();
  const people = useWatched(map.live.people);
  const me = useWatched(map.me);
  const mine = useWatched(map.mine);
  const world = useWatched(map.world);
  const minute = useWatched(map.minute);
  const { seen } = useWatched(settings);
  return (id) => {
    const w = people.get(id);
    if (!w || w.online === null) return <Busy label="Looking for them" />;
    const { text } = statusOf(w, seen[id] ?? null, { ...mine, ...(id === me?.id && { at: null }), regionName: (r) => regionName(world, r) }, Infinity, minute);
    return w.online && w.sought ? <>{text} <Busy label="Looking for them" className="ml-1" /></> : text;
  };
}

function Players({ more }: { more?: ReactNode }) {
  const map = getMap();
  const s = useWatched(settings);
  const counts = useWatched(map.live.counts);
  const waiting = useWatched(map.live.waiting);
  const me = useWatched(map.me);
  const status = useStatus();
  const close = useSyncExternalStore(map.camera.subscribe, () => map.camera.get().scale >= CLOSE);
  const [adding, setAdding] = useState(false);
  return (
    <Section title="Players" side={<Small icon={adding ? X : Plus} label={adding ? "Done" : "Track a player"} tip onClick={() => setAdding(!adding)} />}>
      {adding ? <NameField label="Player's name" without={[...s.tracked.map((t) => t.name), ...(me ? [me.name] : [])]} onPick={track} onDone={() => setAdding(false)} /> : null}
      {me ? <Row lead={<Swatch shape="circle" colour={s.me} of="you" onPick={(c) => change({ me: c })} />} of="you" name={<Followed id={me.id} name={me.name} />} below={status(me.id)} /> : null}
      {s.tracked.filter((t) => t.id !== me?.id).map((t) => (
        <Row
          key={t.id}
          lead={<Swatch shape="circle" colour={t.colour} of={t.name} onPick={(c) => retrack(t.id, { colour: c })} />}
          of={t.name}
          name={<Followed id={t.id} name={t.name} />}
          below={status(t.id)}
          shown={t.shown}
          onShow={() => retrack(t.id, { shown: !t.shown })}
          onDrop={() => untrack(t.id)}
        />
      ))}
      <Row
        lead={<Swatch shape="circle" colour={s.others.colour} of="the others" onPick={(c) => change({ others: { ...s.others, colour: c } })} />}
        of="the others"
        name="Others"
        side={!s.others.shown ? undefined : close ? <Count of={counts.others} busy={waiting.players} /> : "zoom in"}
        shown={s.others.shown}
        onShow={() => change({ others: { ...s.others, shown: !s.others.shown } })}
      />
      {more}
    </Section>
  );
}

/** Which of a pick's kinds are not whole on the map, and where. */
function useMissing(): (kind: Kind) => string | null {
  const map = getMap();
  const over = useWatched(map.live.over);
  const near = useWatched(map.live.near);
  const world = useWatched(map.world);
  return (kind) => {
    if (kind.layer === "creatures") return null;
    const inside = kind.ids.filter((id) => near.kinds.includes(id)).length;
    const all = inside === kind.ids.length ? "Only" : `${inside} of ${kind.ids.length} only`;
    if (inside) return `${all} inside the dashed square`;
    const regions = [...over].filter(([, kinds]) => kinds.some((k) => kind.ids.includes(k))).map(([r]) => r);
    if (!regions.length) return null;
    return `Too many in ${regions.length > 2 ? `${regions.length} regions` : regions.map((r) => regionName(world, r)).join(" and ")}`;
  };
}

/** Moved with the mouse: the first is drawn over the rest. */
function Picks() {
  const map = getMap();
  const { picks } = useWatched(settings);
  const kinds = useWatched(map.kinds);
  const counts = useWatched(map.live.counts);
  const waiting = useWatched(map.live.waiting);
  const missing = useMissing();
  const { held, row } = useMoving(move);
  const order = held ? held.order.flatMap((key) => picks.filter((p) => p.key === key)) : picks;
  if (!kinds || !picks.length) return null;
  return (
    <Section title="Creatures & resources">
      <div {...row} className="relative flex flex-wrap gap-0">
        {order.map((p) => {
          const kind = kinds.by.get(p.key);
          if (!kind) return null;
          const here = kind.ids.reduce((n, id) => n + (counts[kind.layer].get(id) ?? 0), 0);
          const busy = kind.layer === "creatures" ? waiting.creatures : kind.ids.some((id) => waiting.resources.includes(id));
          const less = missing(kind);
          return (
            <div key={p.key} data-key={p.key} className={cn("group flex w-full items-center rounded-[10px]", p.key === held?.key && "z-10 bg-card shadow-lg")}>
              <GripVertical className="size-3.5 flex-none cursor-grab text-faint opacity-50 group-hover:opacity-100" strokeWidth={2.4} />
              <div className="min-w-0 flex-1">
                <Row
                  lead={<Swatch shape={kind.shape} colour={p.colour} of={kind.name} onPick={(c) => recolour(p.key, c)} />}
                  of={kind.name}
                  name={kind.name}
                  below={p.shown ? less : null}
                  side={!p.shown || (less && !here && !busy) ? undefined : <Count of={here} busy={busy} />}
                  shown={p.shown}
                  onShow={() => toggle(p.key)}
                  onDrop={() => drop(p.key)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function Ground() {
  const s = useWatched(settings);
  const world = useWatched(getMap().world);
  const oldest = world?.regions.map((r) => r.made).sort()[0];
  return (
    <Section title="Ground" side={oldest ? <span className="font-bold">As of {DAY.format(new Date(oldest))}</span> : null}>
      <Switch label="Paving" on={s.paving} onChange={(paving) => change({ paving })} />
      <Switch label="Tile grid" on={s.grid} onChange={(grid) => change({ grid })} />
      <label className="flex h-9 items-center justify-between gap-4 px-1.5 text-[13.5px] font-extrabold">
        Marker size
        <input type="range" min={0.5} max={2} step={0.25} value={s.size} onChange={(e) => change({ size: Number(e.target.value) })} className="w-36 accent-primary" />
      </label>
    </Section>
  );
}

/** One row of a kind to pick; how many there are only of a creature, as a resource is counted once picked. */
function Pickable({ kind: k }: { kind: Kind }) {
  const pick = useWatched(settings).picks.find((p) => p.key === k.key);
  const tier = k.tier > 0 && !k.key.startsWith("g:") ? `T${k.tier}` : "";
  return (
    <Row
      lead={<Slot>{<Mark shape={k.shape} colour={pick?.colour ?? "var(--track)"} />}</Slot>}
      of={k.name}
      name={k.name}
      side={k.layer === "creatures" ? <Here kind={k} tier={tier} /> : tier}
      shown={!!pick?.shown}
      onShow={() => toggle(k.key)}
    />
  );
}

function Here({ kind, tier }: { kind: Kind; tier: string }) {
  const { creatures } = useWatched(getMap().live.counts);
  const here = kind.ids.reduce((sum, id) => sum + (creatures.get(id) ?? 0), 0);
  return [tier, here ? count(here) : ""].filter(Boolean).join(" · ");
}

function Choose({ list, find }: { list: Kind[]; find: string }) {
  const found = list.filter(finder(find));
  const heads = new Map<string, Kind[]>();
  for (const k of found) {
    const head = k.key.startsWith("g:") ? "Groups" : k.tag || "Others";
    heads.set(head, [...(heads.get(head) ?? []), k]);
  }
  return [...heads].map(([head, kinds]) => (
    <Section key={head} title={head}>
      {kinds.map((k) => (
        <Pickable key={k.key} kind={k} />
      ))}
    </Section>
  ));
}

const LAYOUTS = [
  { by: "tiers", name: "Tiers" },
  { by: "items", name: "Items" },
] as const;

/** Whole tiers of a sort at once, or one item at a time; a search is among both. */
function Resources({ kinds, find }: { kinds: Kinds; find: string }) {
  const { resourcesBy } = useWatched(settings);
  if (find.trim()) return <Choose list={[...kinds.groups, ...kinds.resources]} find={find} />;
  return (
    <>
      <div className="mx-0.5 mb-2 grid grid-cols-2 gap-0.5 rounded-[11px] bg-soft p-[3px]">
        {LAYOUTS.map(({ by, name }) => (
          <button
            key={by}
            type="button"
            aria-pressed={by === resourcesBy}
            onClick={() => change({ resourcesBy: by })}
            className={cn(
              "h-7 rounded-[9px] text-[13px] font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring",
              by === resourcesBy ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {name}
          </button>
        ))}
      </div>
      {resourcesBy === "tiers" ? <Sorts sorts={kinds.sorts} names={kinds.names.resources} /> : <Choose list={kinds.resources} find="" />}
    </>
  );
}

const KINDS: PlaceKind[] = ["claim", "dungeon", "temple", "ruins", "event", "tree", "watchtower", "cave"];

function Places() {
  const s = useWatched(settings);
  const all = [...useWatched(getMap().live.places).values()];
  const sum = (of: (p: (typeof all)[number]) => number) => count(all.reduce((n, p) => n + of(p), 0));
  return (
    <>
      {KINDS.map((k) => (
        <Row
          key={k}
          lead={<Slot>{<BadgeIcon badge={k} />}</Slot>}
          of={BADGES[k].name}
          name={BADGES[k].name}
          side={sum((p) => p.places.filter((x) => x.kind === k).length)}
          shown={s.places.includes(k)}
          onShow={() => change({ places: s.places.includes(k) ? s.places.filter((x) => x !== k) : [...s.places, k] })}
        />
      ))}
      <Row lead={<Slot>{<BadgeIcon badge="bank" />}</Slot>} of="Regional banks" name="Regional banks" side={sum((p) => p.banks.length)} shown={s.banks} onShow={() => change({ banks: !s.banks })} />
      <Row lead={<Slot>{<BadgeIcon badge="warp" />}</Slot>} of="Waystones" name="Waystones" side={sum((p) => p.stones.length)} shown={s.stones} onShow={() => change({ stones: !s.stones })} />
      <div className="mt-1 flex flex-col gap-1 pl-9 text-[12.5px] font-bold text-muted-foreground">
        {(["warp", "stand", "far"] as const).map((b) => (
          <span key={b} className="flex items-center gap-2">
            <BadgeIcon badge={b} size={14} />
            {BADGES[b].name}
          </span>
        ))}
      </div>
    </>
  );
}

const TABS = ["On the map", "Creatures", "Resources", "Places"] as const;

export function Layers({ players, onClose }: { players?: ReactNode; onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("On the map");
  const [find, setFind] = useState("");
  const kinds = useWatched(getMap().kinds);
  const { kinds: coming } = useWatched(getMap().without);
  const tabs = TABS.map((t) => (
    <button
      key={t}
      type="button"
      aria-pressed={t === tab}
      onClick={() => setTab(t)}
      className={cn(
        "h-8 rounded-[10px] px-2 text-[13px] font-extrabold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring @max-[640px]:px-[5px] @max-[640px]:text-[12px]",
        t === tab ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {t}
    </button>
  ));
  return (
    <Panel title={tabs} onClose={onClose}>
      {tab === "Creatures" || tab === "Resources" ? (
        <label className="mx-2.5 mb-2 flex h-9 flex-none items-center gap-2 rounded-[11px] bg-soft px-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--ring)]">
          <Search className="size-4 text-faint" strokeWidth={2.4} />
          <input
            key={tab}
            autoFocus={matchMedia("(pointer: fine)").matches}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            aria-label={`Search ${tab.toLowerCase()}`}
            placeholder={`Search ${tab.toLowerCase()}`}
            className="min-w-0 flex-1 bg-transparent text-[14px] font-bold outline-none placeholder:text-faint"
          />
        </label>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2.5">
        {tab === "On the map" ? (
          <>
            <Players more={players} />
            <Picks />
            <Ground />
          </>
        ) : null}
        {(tab === "Creatures" || tab === "Resources") && !kinds ? (
          <>
            {coming === "failed" ? <p className="px-1.5 py-1 text-[13px] font-bold text-muted-foreground">No answer from the relays, still trying</p> : null}
            <Skeleton rows={9} />
          </>
        ) : null}
        {tab === "Creatures" && kinds ? <Choose list={kinds.creatures} find={find} /> : null}
        {tab === "Resources" && kinds ? <Resources kinds={kinds} find={find} /> : null}
        {tab === "Places" ? <Places /> : null}
      </div>
    </Panel>
  );
}
