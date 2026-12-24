import { describe, expect, it } from "vitest";
import { countedSkills, totalLevel, totalXp } from "#race/totals.ts";

// A row of bitjita's /api/leaderboard/skills (public), read on 2026-12-21: its skills' XP by skill id, and the
// totalXP and totalLevel it shows.
const ROW = {
  skillXP: {
    2: 4382, 3: 3422, 4: 2664, 5: 6, 6: 9820, 7: 1072946, 8: 286, 9: 923, 10: 154487575, 11: 800, 12: 500,
    13: 1362581, 14: 54226216, 15: 125960, 17: 626921, 18: 303784, 19: 339584, 21: 575022,
  } as Record<number, number>,
  totalXP: 213143392,
  totalLevel: 523,
};

// skill_desc's ids: 1 ANY and 22 Hexite Gathering besides the 18 skills.
const GAME_SKILLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 21, 22];

describe("the totals", () => {
  const counted = countedSkills(GAME_SKILLS);
  const stacks = new Map<number, number>([[1, 0], [22, 5000], ...Object.entries(ROW.skillXP).map(([k, v]) => [Number(k), v] as [number, number])]);

  it("count the 18 skills bitjita counts", () => {
    expect(counted).toHaveLength(18);
    expect(counted).not.toContain(1);
    expect(counted).not.toContain(22);
  });

  it("match bitjita's Total XP and Total level", () => {
    expect(totalXp(stacks, counted)).toBe(ROW.totalXP);
    expect(totalLevel(stacks, counted)).toBe(ROW.totalLevel);
  });

  it("count a skill with no row at level 1", () => {
    const one = new Map<number, number>([[9, 0]]);
    expect(totalLevel(one, counted)).toBe(18);
    expect(totalXp(one, counted)).toBe(0);
  });
});
