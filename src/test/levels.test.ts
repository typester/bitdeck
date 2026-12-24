import { describe, expect, it } from "vitest";
import { levelProgress } from "#race/ranking.ts";
import { count, short } from "#format.ts";
import { levelOf, xpForLevel } from "#levels.ts";

describe("levels", () => {
  it("are the server's", () => {
    expect([2, 10, 50, 60, 80, 100, 110].map(xpForLevel)).toEqual([520, 7540, 957330, 2871080, 25698250, 229734400, 686845760]);
    expect(levelOf(957330)).toBe(50);
    expect(levelOf(957329)).toBe(49);
    expect(levelOf(0)).toBe(1);
  });

  it("says how far into its level an XP total is", () => {
    expect(levelProgress(46_374_525).level).toBe(85);
    expect(Math.round(levelProgress(46_374_525).pct * 1000) / 10).toBe(37.7);
    expect(levelProgress(41_492_512).level).toBe(84);
    expect(Math.round(levelProgress(41_492_512).pct * 1000) / 10).toBe(36.1);
    expect(levelProgress(xpForLevel(85)).pct).toBe(0);
  });
});

describe("numbers", () => {
  it("shows XP short and in full", () => {
    expect(short(4_530_314)).toBe("4.53M");
    expect(short(2_400_000)).toBe("2.4M");
    expect(short(351_699)).toBe("352k");
    expect(short(999_600)).toBe("1M");
    expect(short(812)).toBe("812");
    expect(count(46_374_525)).toBe("46,374,525");
  });
});
