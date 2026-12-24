// Which kinds of resource a region shows whole. Ferns and bushes number in the hundreds of thousands: such a kind is shown
// only in a square round the view's middle.

import type { Square, Wanted } from "./messages.ts";

/** Resources a region may hold on the map. */
export const MOST = 50_000;
/** That square is this many tiles each way. It moves once the middle has been a while this far from its own. */
const [HALF, AWAY, SETTLE_MS] = [200, 100, 1500];

export interface Plan {
  whole: number[];
  over: number[];
  /** Not counted here yet. */
  unknown: number[];
}

/**
 * The kinds in the list's order while they fit; one that does not is left out and the next tried. A group's kinds come
 * together, the fewest first, so that as many as can be are whole.
 */
export function planOf(kinds: Wanted[], countOf: (kind: number) => number | undefined, most = MOST): Plan {
  const plan: Plan = { whole: [], over: [], unknown: [] };
  const inGroup = (group: string) =>
    kinds.filter((k) => k.group === group).sort((a, b) => (countOf(a.id) ?? Infinity) - (countOf(b.id) ?? Infinity));
  const ordered = kinds.flatMap((k, i) => (k.group === null ? [k] : kinds.findIndex((x) => x.group === k.group) === i ? inGroup(k.group) : []));
  let held = 0;
  for (const id of new Set(ordered.map((k) => k.id))) {
    const count = countOf(id);
    if (count === undefined) plan.unknown.push(id);
    else if (held + count > most) plan.over.push(id);
    else {
      plan.whole.push(id);
      held += count;
    }
  }
  return plan;
}

/** How many a region of this many tiles a side holds, were they everywhere as thick as in a square of it. */
export const guessed = (inSquare: number, region: number): number => Math.round((inSquare * region ** 2) / (2 * HALF) ** 2);

export interface Near {
  square: Square;
  /** Since when the middle has been away from the square's. */
  since: number | null;
}

export function nextNear(old: Near | null, e: number, n: number, now: number): Near {
  const fresh = { square: { e, n, half: HALF }, since: null };
  if (!old) return fresh;
  if (Math.hypot(e - old.square.e, n - old.square.n) < AWAY) return old.since === null ? old : { ...old, since: null };
  if (old.since === null) return { ...old, since: now };
  return now - old.since >= SETTLE_MS ? fresh : old;
}
