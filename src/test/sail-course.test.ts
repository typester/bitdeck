import { describe, expect, it } from "vitest";
import { ROW } from "#map/hex.ts";
import { along, heading, passed } from "#sail/course.ts";
import type { Turn } from "#sail/messages.ts";

const turns: Turn[] = [[0, 0], [100, 0], [100, 100], [300, 100]].map(([e, n]) => ({ e, n, seconds: 1, tiles: 1 }));

describe("a boat on its way", () => {
  it("heads for the next turn until it is near, and never back for one behind it", () => {
    expect(passed(turns, 1, [50, 3])).toMatchObject({ next: 1 });
    expect(passed(turns, 1, [50, 3])!.off).toBeCloseTo(3 * ROW);
    expect(passed(turns, 1, [85, 0])).toMatchObject({ next: 2 });
    expect(passed(turns, 2, [50, 0])).toMatchObject({ next: 2 });
    expect(passed(turns, 3, [299, 100])).toMatchObject({ next: 3 });
  });

  it("has cut a corner once the leg after is the nearer", () => {
    expect(passed(turns, 1, [80, 60])).toMatchObject({ next: 2 });
    expect(passed(turns, 2, [160, 92])).toMatchObject({ next: 3 });
  });

  it("is told which way by name and by degrees, a row being lower than a tile is wide", () => {
    expect([heading([0, 0], [0, 9]), heading([0, 0], [9, 0]).name, heading([9, 9], [0, 0]).name]).toEqual([{ name: "N", degrees: 0 }, "E", "SW"]);
    expect(heading([0, 0], [-1, 100]).name).toBe("N");
    expect(along([0, 0], [3, 4 / ROW])).toBeCloseTo(5);
  });
});
