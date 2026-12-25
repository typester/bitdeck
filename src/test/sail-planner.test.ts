import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { along } from "#sail/course.ts";
import type { BoatInWind, Place, Way } from "#sail/messages.ts";
import { Planner, type Chart, type Engine } from "#sail/planner.ts";

/** A made-up sea far from the world's own: 200 cells each way of open ocean, a wall of land across it with one gap. */
const chart: Chart = { cols: 200, rows: 200, col0: 100, row0: 100 };
const [WIDE, HIGH] = [4, 8 / Math.sqrt(3)];
const WALL = 100;
const GAP = 180;
const land = (col: number, row: number) => col === 0 || row === 0 || col === 199 || row === 199 || (col >= WALL && col < WALL + 5 && Math.abs(row - GAP) > 4);
/** A cell's middle in tiles. */
const cell = (col: number, row: number): Place => [(chart.col0 + col + 0.5) * WIDE, (chart.row0 + row + 0.5) * HIGH];
const isLand = ([e, n]: Place) => land(Math.floor(e / WIDE) - chart.col0, Math.floor(n / HIGH) - chart.row0);

const boat: BoatInWind = { ocean: 23, open: 26, wind: 1, level: 50, boost: 1 };
let wasm: WebAssembly.Module;
beforeAll(async () => {
  wasm = await WebAssembly.compile(readFileSync(new URL("../sail/sail.wasm", import.meta.url)));
});
// The wind is of the moment.
beforeEach(() => void vi.useFakeTimers({ now: 1_797_737_000_000, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

async function planner() {
  const cells = new Uint8Array((chart.cols * chart.rows) / 4);
  for (let i = 0; i < chart.cols * chart.rows; i++) if (!land(i % chart.cols, Math.floor(i / chart.cols))) cells[i >> 2] |= 2 << ((i & 3) * 2);
  const { exports } = await WebAssembly.instantiate(wasm);
  return new Planner(exports as unknown as Engine, cells.buffer, chart);
}
const [HERE, THERE] = [cell(20, 40), cell(180, 40)];
async function under(to = THERE, from = HERE) {
  const p = await planner();
  return { p, told: [...p.sail(from, to, boat)] };
}
const sum = (w: Way, of: "seconds" | "tiles", from = 1) => w.turns.slice(from).reduce((all, t) => all + t[of], 0);
/** Whether a straight way between two places has land on it. */
const blocked = (a: Place, b: Place) => Array.from({ length: 400 }, (_, i) => i / 399).some((t) => isLand([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));

describe("a voyage", () => {
  it("goes round the land in straight legs, told at once and then with what the wind saves", async () => {
    const { told } = await under();
    expect(told).toHaveLength(2);
    const [first, way] = told as Way[];
    expect(first.saves).toBeNull();
    // Fewer turns and farther from the coast is worth some seconds.
    expect(way.saves).toBeGreaterThan(-40);
    expect(along([way.turns[0].e, way.turns[0].n], HERE)).toBeLessThan(1);
    expect(along([way.turns.at(-1)!.e, way.turns.at(-1)!.n], THERE)).toBeLessThan(6);
    for (let i = 1; i < way.turns.length; i++) expect(blocked([way.turns[i - 1].e, way.turns[i - 1].n], [way.turns[i].e, way.turns[i].n])).toBe(false);
    expect(way.turns.some(({ e, n }) => Math.abs(e - cell(WALL, 0)[0]) < 60 && Math.abs(n - cell(0, GAP)[1]) < 60)).toBe(true);
    expect([way.seconds, way.tiles, way.next, way.walk, way.there]).toEqual([sum(way, "seconds"), sum(way, "tiles"), 1, [0, 0], false]);
    // 26 world units a second, and at most 0.6 as much again by the wind.
    const calm = (way.tiles * 17.3205) / 26;
    expect(way.seconds).toBeLessThanOrEqual(calm + 1);
    expect(way.seconds).toBeGreaterThan(calm / 1.6 - 1);
  });

  it("has as many turns as make it quicker where nobody steers by hand", async () => {
    const [few, many] = await Promise.all([true, false].map(async (byHand) => [...(await planner()).sail(HERE, THERE, boat, byHand)].at(-1)!));
    expect(many.turns.length).toBeGreaterThan(few.turns.length);
    expect(many.seconds).toBeLessThanOrEqual(few.seconds);
  });

  it("begins and ends on foot where that is inland, and there is none without a sea", async () => {
    const { told } = await under(cell(102, 40), [cell(0, 40)[0] - 40, cell(0, 40)[1]]);
    const way = told.at(-1)!;
    expect(way.walk[0]).toBeGreaterThan(30);
    expect(way.walk[1]).toBeGreaterThan(3);
    const dry = await planner();
    expect([...dry.sail([0, 0], [1e6, 1e6], boat)]).toEqual([null]);
  });

  it("is kept up as the boat goes, its turns the same, until it is there", async () => {
    const { p, told } = await under();
    const way = told.at(-1)!;
    let left = way.seconds;
    for (let i = 1; i < way.turns.length; i++) {
      const [a, b] = [way.turns[i - 1], way.turns[i]];
      for (const t of [0.25, 0.5, 0.75]) {
        const now = p.at([a.e + (b.e - a.e) * t, a.n + (b.n - a.n) * t])!;
        expect(now.turns).toBe(way.turns);
        expect(now.seconds).toBeLessThan(left);
        left = now.seconds;
      }
    }
    expect(p.at([way.turns.at(-1)!.e + 5, way.turns.at(-1)!.n])).toMatchObject({ there: true, seconds: 0, tiles: 0 });
    // Ashore after that it stays there.
    expect(p.at(HERE)).toMatchObject({ there: true });
  });

  it("bears some swaying, and is another from where the boat has gone aside", async () => {
    const { p, told } = await under();
    const way = told.at(-1)!;
    const [a, b] = way.turns;
    const [e, n] = [a.e + (b.e - a.e) * 0.3, a.n + (b.n - a.n) * 0.3];
    expect(p.at([e + 10, n])!.turns).toBe(way.turns);
    // Behind the wall's foot, from where the next turn cannot be seen.
    const aside = cell(90, 20);
    const now = p.at(aside)!;
    const [anew] = [...(await planner()).sail(aside, THERE, boat)] as Way[];
    expect(now.seconds).toBeLessThan(anew.seconds + 10.5);
    expect(blocked(aside, [now.turns[now.next].e, now.turns[now.next].n])).toBe(false);
    expect(now.saves).toBe(way.saves);
  });

  it("starts at the nearest sea while its sailor is ashore", async () => {
    const { p } = await under();
    const ashore = cell(102, 60);
    const way = p.at(ashore)!;
    expect(way.walk[0]).toBeGreaterThan(3);
    expect(along([way.turns[0].e, way.turns[0].n], ashore)).toBeCloseTo(way.walk[0]);
  });

  it("goes by the wind of now, and by that of an hour on once an hour is gone", async () => {
    const { p, told } = await under();
    const way = told.at(-1)!;
    const wind = () => p.winds(cell(20, 40), [WIDE, HIGH], 1, 1)[0];
    const before = wind();
    const { e, n } = way.turns[1];
    const near: Place = [HERE[0] + (e - HERE[0]) * 0.2, HERE[1] + (n - HERE[1]) * 0.2];
    vi.advanceTimersByTime(50 * 60_000);
    expect(p.at(near)!.turns).toBe(way.turns);
    vi.advanceTimersByTime(24 * 3600_000);
    const now = p.at(near)!;
    expect(now.turns).not.toBe(way.turns);
    expect([now.saves, now.there]).toEqual([way.saves, false]);
    expect(Math.abs(wind() - before)).toBeGreaterThan(3);
  });

  it("tells the wind over the sea alone", async () => {
    const p = await planner();
    const degrees = p.winds(cell(10, 10), [WIDE * 91, HIGH], 2, 1);
    expect(degrees[0]).toBeGreaterThanOrEqual(0);
    expect(degrees[0]).toBeLessThanOrEqual(360);
    expect(degrees[1]).toBeNaN();
  });
});
