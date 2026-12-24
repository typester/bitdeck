// Skill levels as the server computes them (game/entities/experience_stack.rs), in single precision: 520 XP at level 2,
// 7,540 at 10, 957,330 at 50.

const MAX_LEVEL = 125;
const f32 = Math.fround;
const GROWTH = f32(Math.pow(2, f32(0.158)));

export function xpForLevel(level: number): number {
  if (level > MAX_LEVEL) return -1;
  const a = f32(Math.pow(GROWTH, level));
  const ratio = f32(f32(a - GROWTH) / f32(f32(GROWTH * GROWTH) - GROWTH));
  return Math.floor(f32(52 * ratio)) * 10;
}

const THRESHOLDS = [0, ...Array.from({ length: MAX_LEVEL }, (_, i) => xpForLevel(i + 1))];

export function levelOf(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= THRESHOLDS[level + 1]) level += 1;
  return level;
}
