// Where on its way a boat is.

import { ROW } from "#map/hex.ts";
import type { Place, Turn } from "./messages.ts";

/** Near enough to a turn to go on to the next. */
export const REACHED = 18;

/** Tiles between two places, as the crow flies. */
export const along = (a: Place, b: Place): number => Math.hypot(b[0] - a[0], (b[1] - a[1]) * ROW);

/** How far a place is off a leg, and how much of the leg lies behind it, 0 to 1. */
function beside(at: Place, a: Turn, b: Turn): { off: number; done: number } {
  const [bx, by] = [b.e - a.e, (b.n - a.n) * ROW];
  const [px, py] = [at[0] - a.e, (at[1] - a.n) * ROW];
  const long = bx * bx + by * by;
  const done = long ? Math.min(Math.max((px * bx + py * by) / long, 0), 1) : 1;
  return { off: Math.hypot(px - bx * done, py - by * done), done };
}

/** The turn a boat heads for now, no earlier than the one it headed for, and how far off its way it is. */
export function passed(turns: Turn[], next: number, at: Place): { next: number; off: number } | null {
  const last = turns.length - 1;
  if (last < 1) return null;
  let best = { next: Math.min(next, last), off: beside(at, turns[Math.min(next, last) - 1], turns[Math.min(next, last)]).off };
  // A corner cut short: the leg after may be the nearer already.
  for (let k = best.next + 1; k <= Math.min(next + 2, last); k++) {
    const { off } = beside(at, turns[k - 1], turns[k]);
    if (off < best.off - 1) best = { next: k, off };
  }
  while (best.next < last && along(at, [turns[best.next].e, turns[best.next].n]) < REACHED) best = { next: best.next + 1, off: best.off };
  return best;
}

const NAMES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Which way from one place to another: by name, and in degrees from north toward east. */
export function heading(a: Place, b: Place): { name: string; degrees: number } {
  const degrees = ((Math.atan2(b[0] - a[0], (b[1] - a[1]) * ROW) * 180) / Math.PI + 360) % 360;
  return { name: NAMES[Math.round(degrees / 45) % 8], degrees };
}
