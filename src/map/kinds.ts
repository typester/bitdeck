// The game's kinds of creature and resource, read from idc-global and kept for a week, and what a pick stands for.

import { query } from "#relay/oneshot.ts";
import type { Shape } from "./look.ts";

export interface Kind {
  /** "c:Ox", "r:221899210", or "g:3:Tree" for every resource of one tier and tag. */
  key: string;
  name: string;
  tier: number;
  shape: Shape;
  layer: "creatures" | "resources";
  ids: number[];
  /** A resource's sort, as "Tree". */
  tag: string;
}

export interface Kinds {
  by: Map<string, Kind>;
  creatures: Kind[];
  resources: Kind[];
  groups: Kind[];
  sorts: Sort[];
  names: Record<Kind["layer"], Map<number, string>>;
}

/** One sort of resource in tiers 1 to 10: each a group, its only kind, or nothing. */
export interface Sort {
  name: string;
  tiers: (Kind | null)[];
  /** The first of those gathered alike. */
  first: boolean;
}

interface Saved {
  at: number;
  /** Id, name, tier, whether it is hunted. */
  enemies: [number, string, number, boolean][];
  /** Id, name, tier, sort. */
  resources: [number, string, number, string][];
}

/** The order of the sorts, those gathered alike together, the longest names cut short. One not here yet goes last. */
const SORTS: Record<string, string>[] = [
  { Tree: "Tree", "Hexite Infused Tree": "Infused Tree" },
  { "Ore Vein": "Ore Vein", Rock: "Rock", "Rock Boulder": "Rock Boulder", "Rock Outcrop": "Rock Outcrop" },
  { Clay: "Clay", Sand: "Sand", Dirt: "Dirt" },
  { "Fiber Plant": "Fiber Plant", Flower: "Flower", Berry: "Berry", Mushroom: "Mushroom" },
  { Research: "Research" },
  { "Lake Fish School": "Lake School", "Lake Fish Spot": "Lake Spot", "Ocean Fish School": "Ocean School", "Chummed Ocean Fish School": "Chummed", Baitfish: "Baitfish", Mollusks: "Mollusks", "Trophy Fishing Node": "Trophy Fish" },
];
/** Inside dungeons, which the map does not show. */
const NOT_SHOWN = "Dungeon";
/** A sort has a row from this many tiers on. */
const TIERS = 5;

const KEY = "map:kinds:v1";
const WEEK_MS = 7 * 86_400_000;

async function read(): Promise<Saved> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (saved && Date.now() - saved.at < WEEK_MS) return saved;
  } catch {
    // Read again.
  }
  const rows = await query("idc-global", ["enemy_desc", "resource_desc"], ["SELECT * FROM enemy_desc", "SELECT * FROM resource_desc"]);
  const saved: Saved = {
    at: Date.now(),
    enemies: (rows.get("enemy_desc") ?? []).map((r) => [Number(r.enemy_type), String(r.name), Number(r.tier), r.huntable === true]),
    resources: (rows.get("resource_desc") ?? []).map((r) => [Number(r.id), String(r.name), Number(r.tier), String(r.tag)]),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Read again next time.
  }
  return saved;
}

export function kindsOf({ enemies, resources }: Pick<Saved, "enemies" | "resources">): Kinds {
  const creatures = new Map<string, Kind & { tier: number }>();
  for (const [id, full, tier, huntable] of enemies) {
    const name = full.replace(/^(Male|Female) /, "");
    const same = creatures.get(name);
    if (same) same.ids.push(id);
    else creatures.set(name, { key: `c:${name}`, name, tier, shape: huntable ? "square" : "triangle", layer: "creatures", ids: [id], tag: huntable ? "Animals" : "Monsters" });
  }
  const single: Kind[] = resources.map(([id, name, tier, tag]) => ({ key: `r:${id}`, name, tier, shape: "diamond", layer: "resources", ids: [id], tag }));
  const groups = new Map<string, Kind>();
  for (const r of single) {
    const key = `g:${r.tier}:${r.tag}`;
    const same = groups.get(key);
    if (same) same.ids.push(...r.ids);
    else groups.set(key, { ...r, key, name: r.tier >= 0 ? `T${r.tier} ${r.tag}` : r.tag, ids: [...r.ids] });
  }
  const byName = (a: Kind, b: Kind) => a.name.localeCompare(b.name);
  const animals = [...creatures.values()].filter((k) => k.shape === "square").sort((a, b) => b.tier - a.tier || byName(a, b));
  const monsters = [...creatures.values()].filter((k) => k.shape === "triangle").sort(byName);
  const several = [...groups.values()].filter((g) => g.tag && g.ids.length > 1).sort((a, b) => a.tag.localeCompare(b.tag) || a.tier - b.tier);
  const all = [...animals, ...monsters, ...single, ...several];
  const tiers = new Map<string, Sort["tiers"]>();
  for (const g of groups.values()) {
    if (!g.tag || g.tag === NOT_SHOWN || g.tier < 1 || g.tier > 10) continue;
    const row = tiers.get(g.tag) ?? Array.from({ length: 10 }, () => null);
    row[g.tier - 1] = g.ids.length > 1 ? g : single.find((k) => k.ids[0] === g.ids[0])!;
    tiers.set(g.tag, row);
  }
  const known = new Set(SORTS.flatMap((s) => Object.keys(s)));
  const rest = [...tiers].filter(([tag, row]) => !known.has(tag) && row.filter(Boolean).length >= TIERS).map(([tag]) => tag);
  const sorts = [...SORTS, Object.fromEntries(rest.sort().map((tag) => [tag, tag]))].flatMap((alike) =>
    Object.entries(alike)
      .filter(([tag]) => tiers.has(tag))
      .map(([tag, name], i): Sort => ({ name, tiers: tiers.get(tag)!, first: i === 0 })),
  );
  return {
    by: new Map(all.map((k) => [k.key, k])),
    creatures: [...animals, ...monsters],
    resources: single.sort((a, b) => a.tag.localeCompare(b.tag) || a.tier - b.tier || byName(a, b)),
    groups: several,
    sorts,
    names: { creatures: namesOf([...animals, ...monsters]), resources: namesOf(single) },
  };
}

/** Whether a kind is one of those typed: every word in its name or its sort, "trees" as "tree", "t3" and "tier 3" its tier. */
export function finder(typed: string): (k: Kind) => boolean {
  const words = typed.toLowerCase().replace(/\btier (?=\d)/g, "t").split(/\s+/).filter(Boolean);
  const one = (w: string) => (w.length > 3 ? w.replace(/ies$/, "y").replace(/s$/, "") : w);
  return (k) => words.every((w) => (/^t\d+$/.test(w) ? w === `t${k.tier}` : [k.name, k.tag].some((n) => n.toLowerCase().includes(one(w)))));
}

const namesOf = (kinds: Kind[]) => new Map(kinds.flatMap((k) => k.ids.map((id) => [id, k.name] as const)));

export const loadKinds = async (): Promise<Kinds> => kindsOf(await read());
