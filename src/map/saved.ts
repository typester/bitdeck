// The places a visitor keeps by names of their own, in this browser; and places from elsewhere, not kept until they say so:
// copied in the game, or from a link of this page.
//   #p=<token>, a map of  v  the format (1), and  p  the places, each [name, tile east, tile north]
// Behind the # a browser keeps it to itself: where somebody's places are is told to no server.

import { fromToken, toToken } from "#lib/token.ts";
import { Watched } from "#lib/watched.ts";

export interface Saved {
  name: string;
  e: number;
  n: number;
  /** One that stays. */
  fixed?: boolean;
}

const KEY = "places:v1";
/** More than anybody keeps by hand; a link may hold any number. */
const MOST = 1000;
/** Of a name. */
export const LONGEST = 60;
/** Tiles a side of the world. */
const WORLD = 12_800;

export const same = (a: Pick<Saved, "e" | "n">, b: Pick<Saved, "e" | "n">): boolean => Math.abs(a.e - b.e) < 1 && Math.abs(a.n - b.n) < 1;

/** Whole tiles in the world, a name of a bearable length, each place once: all that is ever kept or shown. */
export function clean(all: unknown): Saved[] {
  const out: Saved[] = [];
  for (const p of Array.isArray(all) ? all : []) {
    if (out.length === MOST) break;
    const { name, e, n, fixed } = (p ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || typeof e !== "number" || typeof n !== "number") continue;
    const place: Saved = { name: name.trim().slice(0, LONGEST), e: Math.round(e), n: Math.round(n), ...(fixed === true && { fixed }) };
    if (!(place.e > 0 && place.n > 0 && place.e < WORLD && place.n < WORLD) || out.some((x) => same(x, place))) continue;
    out.push(place);
  }
  return out;
}

function read(): Saved[] {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export const saved = new Watched<Saved[]>(read());
/** Those a link or a paste brought, until they are kept or let go. */
export const offered = new Watched<Saved[]>([]);

/** What keeps them: told of each change with those now and those before. */
export interface Keeper {
  keep(now: Saved[], before: Saved[]): void;
  /** Whether they stay in the order they are put in. */
  ordered: boolean;
  /** Where a link to them leads. */
  site: string;
}

const browser: Keeper = {
  keep(now) {
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      // Not kept: they last until the page closes.
    }
  },
  ordered: true,
  site: globalThis.location?.origin,
};
export let keeper = browser;

/** Has another keep them, from the first on: what it holds is put into `saved`, by `clean`, or one left out there would pass for one let go of. */
export function keptBy(other: Keeper) {
  keeper = other;
  saved.set([]);
}

if (typeof window !== "undefined") window.addEventListener("storage", (e) => e.key === KEY && keeper === browser && saved.set(read()));

function keep(all: Saved[]) {
  const before = saved.get();
  saved.set(clean(all));
  keeper.keep(saved.get(), before);
}

export const nameOf = ({ name, e, n }: Saved): string => name || `${n}, ${e}`;

/** Holds out those not kept yet, beside what is held out already. */
export function offer(places: Saved[]) {
  offered.set(clean([...places, ...offered.get()]).filter((p) => !saved.get().some((x) => same(x, p))));
}

/** Puts it on the list, or gives the one there is another name. */
export function save(place: Saved) {
  const all = saved.get();
  keep(all.some((p) => same(p, place)) ? all.map((p) => (same(p, place) ? { ...p, name: place.name } : p)) : [...all, place]);
  offered.set(offered.get().filter((p) => !same(p, place)));
}

/** Those not kept yet; a name given here stays. */
export function saveAll(places: Saved[]) {
  keep([...saved.get(), ...places]);
  offered.set(offered.get().filter((p) => !places.some((x) => same(x, p))));
}

export const forget = (place: Saved) => keep(saved.get().filter((p) => !same(p, place)));

/** Puts one back where it was. */
export const putBack = (place: Saved, at: number) => keep([...saved.get().slice(0, at), place, ...saved.get().slice(at)]);

export const keyOf = ({ e, n }: Saved): string => `${e},${n}`;

/** One in front of another, or last. */
export function move(key: string, before: string | null) {
  const held = saved.get().find((p) => keyOf(p) === key);
  if (!held || key === before) return;
  const rest = saved.get().filter((p) => p !== held);
  const at = before === null ? rest.length : rest.findIndex((p) => keyOf(p) === before);
  if (at >= 0) keep([...rest.slice(0, at), held, ...rest.slice(at)]);
}

/** Two numbers, north first as the game has them, with the letters or without. */
const ALONE = /^[\s([]*(?:n[\s:.=]*)?(\d+(?:\.\d+)?)(?:\s*n)?[\s,;/]+(?:e[\s:.=]*)?(\d+(?:\.\d+)?)(?:\s*e)?[\s)\].]*$/i;

/** The places in a text: the game's own links, (coord=N,E) or [a name](coord=N,E), as many as there are; or two numbers alone. */
export function placesIn(text: string): Saved[] {
  const links = [...text.matchAll(/(?:\[([^[\]]{0,200})\] ?)?\(coord=(\d+),\s*(\d+)\)/g)].map(([, name = "", n, e]) => [name, n, e]);
  const [, n, e] = links.length ? [] : (ALONE.exec(text) ?? []);
  return clean([...links, ...(n && e ? [["", n, e]] : [])].map((x) => ({ name: x[0], e: Number(x[2]), n: Number(x[1]) })));
}

export const linkTo = (places: Saved[]): string => `${keeper.site}/#p=${toToken({ v: 1, p: places.map(({ name, e, n }) => [name, e, n]) })}`;

/** The places in the part of an address behind its #. */
export function placesOf(hash: string): Saved[] {
  const { v, p } = (fromToken(new URLSearchParams(hash.slice(1)).get("p") ?? "") ?? {}) as Record<string, unknown>;
  return v === 1 && Array.isArray(p) ? clean(p.map((x) => (Array.isArray(x) ? { name: x[0], e: x[1], n: x[2] } : null))) : [];
}
