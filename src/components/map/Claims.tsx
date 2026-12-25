import { Search } from "lucide-react";
import { useEffect } from "react";
import { BadgeIcon } from "./icons.tsx";
import { Panel, Section } from "./parts.tsx";
import { Tier } from "./Tiers.tsx";
import { Skeleton } from "#components/Busy.tsx";
import { useWatched, Watched } from "#lib/watched.ts";
import { count } from "#format.ts";
import { cn } from "#lib/utils.ts";
import { regionName } from "#map/ground.ts";
import { distance, whereTo } from "#map/hex.ts";
import { canWarp, claimsIn, isMarket, type Claim } from "#map/spots.ts";
import { getMap } from "#map/view.ts";
import { energy } from "#map/warp.ts";

const HAVING = [
  { name: "Market", badge: "market", has: isMarket },
  { name: "Regional bank", badge: "bank", has: (c: Claim) => c.services.includes("Regional Bank") },
  { name: "Waystone", badge: "warp", has: (c: Claim) => !!c.stone },
] as const;
type Having = (typeof HAVING)[number]["name"];

/** What is asked of the claims listed, as it was left: until the page closes. */
const asked = new Watched<{ typed: string; having: Having[]; tiers: number[] }>({ typed: "", having: [], tiers: [] });
const MOST_ROWS = 150;

const flip = <T,>(list: T[], one: T) => (list.includes(one) ? list.filter((x) => x !== one) : [...list, one]);

function Row({ claim, mine, here, onPick }: { claim: Claim; mine: [number, number] | null; here: boolean; onPick: () => void }) {
  const map = getMap();
  const orders = useWatched(map.live.orders).get(claim.id);
  const known = useWatched(map.live.known);
  const { stone } = claim;
  const market = isMarket(claim);
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex w-full items-center gap-2 rounded-[11px] px-1.5 py-[6px] text-left outline-none hover:bg-soft focus-visible:ring-2 focus-visible:ring-ring"
    >
      <BadgeIcon badge={market ? "market" : "claim"} size={20} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[14px] leading-[18px] font-extrabold">{claim.name}</span>
          {stone && canWarp(stone, known) ? (
            <span className="flex-none text-[12.5px] font-extrabold text-ok" title={here ? undefined : "With an empty bag"}>
              Warp {mine ? energy(mine, stone) : ""}
              {here ? "" : "+"}
            </span>
          ) : stone ? (
            <span className="flex-none" title="Stand on its claim once to warp">
              <BadgeIcon badge="stand" size={15} />
            </span>
          ) : null}
        </span>
        <span className="flex items-baseline gap-2 text-[12.5px] leading-4 font-bold text-muted-foreground tabular-nums">
          <span className="min-w-0 flex-1 truncate">{[claim.kind === "claim" ? claim.tier && `T${claim.tier}` : "Town", mine && whereTo(...mine, claim.e, claim.n)].filter(Boolean).join(" · ")}</span>
          {orders ? (
            <span className="flex-none">
              {count(orders.sell)} sell · {count(orders.buy)} buy
            </span>
          ) : null}
        </span>
        {market && !claim.services.includes("Regional Bank") ? <span className="block text-[12.5px] leading-4 font-bold text-warn">No regional bank</span> : null}
      </span>
    </button>
  );
}

/** Every claim, the nearest first: those of the region the character is in, then the other regions'. */
export function Claims({ onPick, onClose }: { onPick: (e: number, n: number) => void; onClose: () => void }) {
  const map = getMap();
  const places = useWatched(map.live.places);
  const world = useWatched(map.world);
  const { at: mine, region: here } = useWatched(map.mine);
  const { typed, having, tiers } = useWatched(asked);
  const ask = (over: Partial<ReturnType<typeof asked.get>>) => asked.set({ ...asked.get(), ...over });

  const all = claimsIn(places.values());
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = HAVING.filter((h) => having.includes(h.name));
  const found = all.filter((c) => words.every((w) => c.name.toLowerCase().includes(w)) && wanted.every((h) => h.has(c)) && (!tiers.length || tiers.includes(c.tier ?? 0)));
  const far = (c: Claim) => (mine ? distance(...mine, c.e, c.n) : 0);
  found.sort((a, b) => Number(b.region === here) - Number(a.region === here) || far(a) - far(b) || a.name.localeCompare(b.name));
  const shown = found.slice(0, MOST_ROWS);
  const regions = [...new Set(shown.map((c) => c.region))];
  const trading = [...new Set(shown.filter(isMarket).map((c) => c.region))].sort((a, b) => a - b).join();
  useEffect(() => {
    for (const r of trading.split(",").filter(Boolean)) map.live.wantOrders(Number(r));
  }, [map, trading]);
  useEffect(() => map.live.ask({ type: "places" }), [map]);
  const top = Math.max(0, ...all.map((c) => c.tier ?? 0));
  const held = new Set(all.map((c) => c.tier));

  return (
    <Panel title={<h2 className="pl-1.5 text-[15px] font-black">Claims</h2>} onClose={onClose}>
      <div className="flex-none px-2.5 pb-2">
        <label className="flex h-9 items-center gap-2 rounded-[11px] bg-soft px-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--ring)]">
          <Search className="size-4 text-faint" strokeWidth={2.4} />
          <input
            autoFocus={matchMedia("(pointer: fine)").matches}
            value={typed}
            onChange={(e) => ask({ typed: e.target.value })}
            aria-label="Search claims"
            placeholder="Search claims"
            className="min-w-0 flex-1 bg-transparent text-[14px] font-bold outline-none placeholder:text-faint"
          />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {HAVING.map(({ name, badge }) => (
            <button
              key={name}
              type="button"
              aria-pressed={having.includes(name)}
              onClick={() => ask({ having: flip(having, name) })}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-[9px] px-2 text-[12.5px] font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring",
                having.includes(name) ? "bg-accent text-accent-foreground" : "bg-soft text-muted-foreground hover:text-foreground",
              )}
            >
              <BadgeIcon badge={badge} size={15} />
              {name}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-[3px] pl-0.5">
          <span className="mr-1.5 text-[12.5px] font-extrabold text-muted-foreground">Tier</span>
          {Array.from({ length: top }, (_, i) => i + 1)
            .filter((t) => held.has(t))
            .map((t) => (
              <Tier key={t} tier={t} label={`Tier ${t}`} on={tiers.includes(t)} onClick={() => ask({ tiers: flip(tiers, t) })} />
            ))}
        </div>
      </div>
      <div key={`${typed} ${having.join()} ${tiers.join()}`} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {regions.map((r) => (
          <Section key={r} title={`${regionName(world, r)} · ${r}`} side={<span className="tabular-nums">{count(found.filter((c) => c.region === r).length)}</span>}>
            {shown
              .filter((c) => c.region === r)
              .map((c) => (
                <Row key={c.id} claim={c} mine={mine} here={r === here} onPick={() => onPick(c.e, c.n)} />
              ))}
          </Section>
        ))}
        {found.length > shown.length ? <div className="px-1.5 pt-2 text-[12.5px] font-bold text-muted-foreground">+{count(found.length - shown.length)} more</div> : null}
        {all.length ? null : <Skeleton rows={9} />}
        {found.length || !all.length ? null : <div className="px-1.5 py-2 text-[13.5px] font-extrabold text-muted-foreground">None</div>}
      </div>
    </Panel>
  );
}
