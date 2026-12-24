import { describe, expect, it } from "vitest";
import { MIN_SPAN_MS, XpTracker } from "#race/rate.ts";

const HUNT = 9;
const MIN = 60_000;
const at = (m: number) => 1_000_000 + m * MIN;
const stacks = (xp: number) => new Map([[HUNT, xp], [2, 500]]);

describe("XP an hour", () => {
  it("counts the gains in the window over the window", () => {
    const t = new XpTracker();
    t.observe(stacks(1000), at(0), true);
    for (let m = 1; m <= 20; m++) t.observe(stacks(1000 + m * 500), at(m), false);
    // 500 a minute for the last 10 minutes.
    expect(t.rate(HUNT, 10 * MIN, at(20))).toEqual({ perHour: 30_000, measuring: false });
    expect(t.rate(HUNT, 5 * MIN, at(20)).perHour).toBe(30_000);
    expect(t.rate(2, 10 * MIN, at(20)).perHour).toBe(0);
  });

  it("measures over the time open until a whole window has passed", () => {
    const t = new XpTracker();
    t.observe(stacks(0), at(0), true);
    expect(t.rate(HUNT, 10 * MIN, at(0) + MIN_SPAN_MS - 1)).toEqual({ perHour: null, measuring: true });
    t.observe(stacks(1000), at(2), false);
    t.observe(stacks(2000), at(4), false);
    // 2,000 in 4 minutes.
    expect(t.rate(HUNT, 10 * MIN, at(4))).toEqual({ perHour: 30_000, measuring: true });
  });

  it("falls to nothing once the gains leave the window", () => {
    const t = new XpTracker();
    t.observe(stacks(0), at(0), true);
    t.observe(stacks(6000), at(1), false);
    expect(t.rate(HUNT, 10 * MIN, at(11)).perHour).toBe(0);
    expect(t.rate(HUNT, 30 * MIN, at(11)).perHour).toBeCloseTo((6000 * 60) / 11);
  });

  it("counts a rise across a short break and starts over after a long one", () => {
    const t = new XpTracker();
    t.observe(stacks(0), at(0), true);
    t.confirm(at(5));
    // A renewed subscription 30 s after the data was last confirmed: the rise counts.
    t.observe(stacks(1000), at(5) + 30_000, true);
    expect(t.rate(HUNT, 10 * MIN, at(6)).perHour).toBe((1000 * 60) / 6);
    // Two minutes without data, then a first answer: the rise is not placed in time; measuring starts over.
    t.observe(stacks(9000), at(8), true);
    expect(t.rate(HUNT, 10 * MIN, at(8) + 30_000)).toEqual({ perHour: null, measuring: true });
    t.observe(stacks(10_000), at(10), false);
    expect(t.rate(HUNT, 10 * MIN, at(10))).toEqual({ perHour: 30_000, measuring: true });
  });

  it("adds the gains of several skills for a Total board", () => {
    const t = new XpTracker();
    const two = (h: number, f: number) => new Map([[HUNT, h], [2, f]]);
    t.observe(two(0, 0), at(0), true);
    for (let m = 1; m <= 10; m++) t.observe(two(m * 500, m * 100), at(m), false);
    expect(t.rateOf([HUNT, 2], 10 * MIN, at(10))).toEqual({ perHour: 36_000, measuring: false });
    expect(t.rateOf([2], 10 * MIN, at(10)).perHour).toBe(6_000);
  });
});
