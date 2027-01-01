// What lies within reach of a point of the map, the nearest first, those of one kind together.

import type { Badge } from "./badges.ts";
import { toScreen, toTiles, type Camera, type Size } from "./camera.ts";
import type { Kind, Kinds } from "./kinds.ts";
import type { MapLive } from "./live.ts";
import type { Figure, Shape } from "./look.ts";
import { STRIDE, type Place, type Waystone } from "./messages.ts";
import { placeAt, within } from "./paths.ts";
import { nameOf, type Saved } from "./saved.ts";
import type { MapSettings } from "./settings.ts";
import type { Spot } from "./spots.ts";

export interface Hit {
  what: "creature" | "resource" | "person" | "place" | "stone" | "bank" | "star";
  name: string;
  note?: string;
  count: number;
  e: number;
  n: number;
  /** From the point, in pixels; a star, larger than the marks and over them, counts as half as far. */
  far: number;
  icon: { shape: Shape; colour: string } | { figure: Figure; colour: string } | { badge: Badge } | { star: "kept" | "offered" };
  /** A player's. */
  person?: string;
  place?: Place;
  stone?: Waystone;
  region?: number;
}

/** A place clicked, with what is there. */
export interface Pin {
  e: number;
  n: number;
  hits: Hit[];
  more: number;
}

const ROWS = 6;

export interface Around {
  camera: Camera;
  size: Size;
  now: number;
  settings: MapSettings;
  live: MapLive;
  kinds: Kinds | null;
  picked: { kind: Kind; colour: string }[];
  spots: Spot[];
  /** The characters watched, the one whose map it is among them. */
  people: { id: string; name: string; colour: string; figure?: Figure; at: [number, number] | null; note: string }[];
  /** The places kept, and those a link brought. */
  stars: (Saved & { kept: boolean })[];
}

export function under(a: Around, x: number, y: number, reach: number): Pin {
  const { camera, live, settings, now } = a;
  const [e, n] = toTiles(camera, a.size, x, y);
  const hits: Hit[] = [];
  const near = (at: [number, number]) => {
    const [sx, sy] = toScreen(camera, a.size, ...at);
    return Math.hypot(sx - x, sy - y);
  };
  /** One of its own, if it is near enough. */
  const add = (at: [number, number], hit: Omit<Hit, "count" | "e" | "n" | "far">, by = 1) => {
    const far = near(at);
    if (far <= reach) hits.push({ ...hit, count: 1, far: far * by, e: at[0], n: at[1] });
  };

  for (const { kind, colour } of a.picked) {
    for (const layer of kind.layer === "creatures" ? (["creatures"] as const) : (["resources", "caves"] as const)) {
      for (const id of kind.ids) {
        const found = [...live.marks[layer].values()].flatMap((m) => within(m, id, e, n, camera.scale, reach, now));
        if (!found.length) continue;
        const nearest = found.reduce((best, f) => (f[2] < best[2] ? f : best));
        const name = a.kinds?.names[kind.layer].get(id) ?? kind.name;
        const same = hits.find((h) => h.name === name && (h.note === "In a cave") === (layer === "caves") && (h.what === "creature" || h.what === "resource"));
        // The sexes of an animal are kinds of their own in the game.
        if (same) {
          same.count += found.length;
          if (nearest[2] < same.far) Object.assign(same, { e: nearest[0], n: nearest[1], far: nearest[2] });
          continue;
        }
        const what = kind.layer === "creatures" ? "creature" : "resource";
        const note = layer === "caves" ? "In a cave" : undefined;
        hits.push({ what, name, note, count: found.length, e: nearest[0], n: nearest[1], far: nearest[2], icon: { shape: kind.shape, colour } });
      }
    }
  }
  for (const m of settings.others.shown ? live.marks.players.values() : []) {
    for (const [, first, count] of m.runs) {
      const { colour } = settings.others;
      for (let i = first; i < first + count; i++) {
        const id = m.ids![i];
        add(placeAt(m.data, i * STRIDE, now), { what: "person", name: m.names![i] || "Player", icon: { shape: "circle", colour }, person: id });
      }
    }
  }
  for (const p of a.people) if (p.at) add(p.at, { what: "person", name: p.name, note: p.note, icon: p.figure ? { figure: p.figure, colour: p.colour } : { shape: "circle", colour: p.colour }, person: p.id });
  for (const s of a.stars) add([s.e, s.n], { what: "star", name: nameOf(s), icon: { star: s.kept ? "kept" : "offered" } }, 0.5);
  for (const s of a.spots) {
    const what = s.stone ? "stone" : s.badge === "bank" ? "bank" : "place";
    add([s.e, s.n], { what, name: s.name, note: s.note, icon: { badge: s.badge }, place: s.place, stone: s.stone, region: s.region });
  }

  hits.sort((p, q) => p.far - q.far);
  return { e: hits[0]?.e ?? e, n: hits[0]?.n ?? n, hits: hits.slice(0, ROWS), more: Math.max(0, hits.length - ROWS) };
}
