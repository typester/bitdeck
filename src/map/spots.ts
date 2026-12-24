// The places' badges at each zoom. Far out the market towns stand out: the other claims are dots, or not there at all.

import { LARGEST, type Badge } from "./badges.ts";
import type { Place, Places, Waystone } from "./messages.ts";
import type { MapSettings } from "./settings.ts";

/** The whole world, a region, closer in. */
export type Level = 0 | 1 | 2;
export const levelOf = (scale: number): Level => (scale < 0.25 ? 0 : scale < 0.9 ? 1 : 2);

export interface Spot {
  badge: Badge;
  e: number;
  n: number;
  /** Against a badge's usual size. */
  size: number;
  region: number;
  name: string;
  note?: string;
  place?: Place;
  stone?: Waystone;
}

/** All but one of the claims with a market have a regional bank too, and no other claim has one (2026-12-23). */
export const isMarket = (p: Place): boolean => p.services.includes("Market");

export type Claim = Place & { region: number; stone?: Waystone };

/** The players' claims and the towns with a market, each with the stone a teleport to it lands at. */
export const claimsIn = (all: Iterable<Places>): Claim[] =>
  [...all].flatMap(({ region, places, stones }) => {
    const landing = new Map(stones.filter((s) => s.receives).map((s) => [s.claim, s]));
    return places.filter((p) => p.kind === "claim" || isMarket(p)).map((p) => ({ ...p, region, stone: landing.get(p.id) }));
  });

/** Whether a teleport takes the character there: the towns, and the claims they have stood on. */
export const canWarp = (s: Waystone, known: ReadonlySet<string>): boolean => s.receives && (s.town || known.has(s.claim));

type Shown = Pick<MapSettings, "places" | "stones" | "banks">;

export function spotsAt(level: Level, all: Iterable<Places>, shown: Shown, known: ReadonlySet<string>): Spot[] {
  const out: Spot[] = [];
  const size = [0, 0.75, 1][level];
  for (const { region, places, stones, banks } of all) {
    for (const p of places) {
      const spot = { e: p.e, n: p.n, region, name: p.name, note: [p.tier && `T${p.tier}`, p.services.join(", ")].filter(Boolean).join(" · "), place: p };
      if (isMarket(p)) out.push({ ...spot, badge: "market", size: level ? LARGEST : 1 });
      else if (level && shown.places.includes(p.kind)) out.push({ ...spot, badge: p.kind, size: p.kind === "claim" && level === 1 ? 0.45 : size });
    }
    if (shown.banks && level === 2) for (const b of banks) out.push({ badge: "bank", e: b.e, n: b.n, size, region, name: "Regional Bank", note: b.name });
    if (!shown.stones || !level) continue;
    for (const s of stones) {
      const badge = canWarp(s, known) ? "warp" : s.receives ? "stand" : "far";
      if (badge === "warp" || level === 2) out.push({ badge, e: s.e, n: s.n, size, region, name: s.kind, note: s.name, stone: s });
    }
  }
  return out;
}
