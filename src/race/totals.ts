// Total XP and Total level as bitjita's leaderboard counts them: every skill but ANY and Hexite Gathering, a skill
// with no XP at level 1.

import { levelOf } from "#levels.ts";

const NOT_COUNTED = new Set([1, 22]);

/** The skills the totals count, out of the game's skill ids. */
export function countedSkills(skillIds: Iterable<number>): number[] {
  return [...skillIds].filter((id) => !NOT_COUNTED.has(id)).sort((a, b) => a - b);
}

export function totalXp(stacks: Map<number, number>, skills: number[]): number {
  let sum = 0;
  for (const id of skills) sum += stacks.get(id) ?? 0;
  return sum;
}

export function totalLevel(stacks: Map<number, number>, skills: number[]): number {
  let sum = 0;
  for (const id of skills) sum += levelOf(stacks.get(id) ?? 0);
  return sum;
}
