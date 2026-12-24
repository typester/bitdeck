// Where marks are along their ways.

import { ROW } from "./hex.ts";
import { STRIDE, type Marks } from "./messages.ts";

/** Where along its way a mark is drawn now. */
export function placeAt(path: ArrayLike<number>, at: number, now: number): [number, number] {
  const long = path[at + 5];
  const t = long <= 0 ? 1 : Math.min(Math.max((now - path[at + 4]) / long, 0), 1);
  return [path[at] + (path[at + 2] - path[at]) * t, path[at + 1] + (path[at + 3] - path[at + 1]) * t];
}

/**
 * Those of a kind within reach of a place, as (E, N, how far in pixels). It goes over tens of thousands at every move of
 * the mouse, so nothing is made for the rest.
 */
export function within(marks: Marks, kind: number, e: number, n: number, scale: number, reach: number, now: number): [number, number, number][] {
  const run = marks.runs.find((r) => r[0] === kind);
  if (!run) return [];
  const { data } = marks;
  const out: [number, number, number][] = [];
  for (let i = run[1] * STRIDE, end = (run[1] + run[2]) * STRIDE; i < end; i += STRIDE) {
    const long = data[i + 5];
    const t = long <= 0 ? 1 : Math.min(Math.max((now - data[i + 4]) / long, 0), 1);
    const x = data[i] + (data[i + 2] - data[i]) * t;
    const dx = (x - e) * scale;
    if (dx > reach || dx < -reach) continue;
    const y = data[i + 1] + (data[i + 3] - data[i + 1]) * t;
    const dy = (y - n) * scale * ROW;
    const far = Math.hypot(dx, dy);
    if (far <= reach) out.push([x, y, far]);
  }
  return out;
}
