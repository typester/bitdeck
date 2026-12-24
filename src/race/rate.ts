// XP an hour over the last few minutes, from the gains seen while the page is open. Each rise of a skill's XP is
// kept with its time; the rate is what came in during the window, over the window, or over the time measured so
// far when the page has not been open that long. A break in the data longer than CONTINUITY_MS starts over, as the
// XP gained meanwhile cannot be placed in time.

export const WINDOWS = [5, 10, 30] as const;
export type WindowMinutes = (typeof WINDOWS)[number];
export const DEFAULT_WINDOW: WindowMinutes = 10;

const KEEP_MS = 30 * 60_000;
export const CONTINUITY_MS = 60_000;
/** Less than this measured, a rate says too little to show. */
export const MIN_SPAN_MS = 60_000;

export interface Rate {
  perHour: number | null;
  /** True until a whole window has been measured. */
  measuring: boolean;
}

export class XpTracker {
  private last = new Map<number, number>();
  private gains = new Map<number, [number, number][]>();
  private since: number | null = null;
  private confirmedAt: number | null = null;

  /**
   * The skills' XP as just read. `fresh` marks a first answer (a new or renewed subscription): its rise counts only
   * if the data was confirmed within CONTINUITY_MS; a later change always counts.
   */
  observe(stacks: Map<number, number>, now: number, fresh: boolean) {
    const continuous =
      this.since !== null && (!fresh || (this.confirmedAt !== null && now - this.confirmedAt <= CONTINUITY_MS));
    if (!continuous) {
      this.last = new Map(stacks);
      this.gains.clear();
      this.since = now;
      this.confirmedAt = now;
      return;
    }
    for (const [skill, xp] of stacks) {
      const before = this.last.get(skill);
      if (before !== undefined && xp > before) {
        const list = this.gains.get(skill) ?? [];
        list.push([now, xp - before]);
        this.gains.set(skill, list);
      }
      this.last.set(skill, xp);
    }
    this.confirmedAt = now;
    this.prune(now);
  }

  /** The data is still live: nothing changed, and nothing was missed. */
  confirm(now: number) {
    if (this.since !== null) this.confirmedAt = now;
  }

  rate(skill: number, windowMs: number, now: number): Rate {
    return this.rateOf([skill], windowMs, now);
  }

  /** What the given skills gained together. */
  rateOf(skills: number[], windowMs: number, now: number): Rate {
    if (this.since === null) return { perHour: null, measuring: true };
    const measured = now - this.since;
    const span = Math.min(windowMs, measured);
    const measuring = measured < windowMs;
    if (span < MIN_SPAN_MS) return { perHour: null, measuring };
    const from = now - windowMs;
    let sum = 0;
    for (const skill of skills) for (const [at, gain] of this.gains.get(skill) ?? []) if (at > from) sum += gain;
    return { perHour: (sum * 3_600_000) / span, measuring };
  }

  private prune(now: number) {
    for (const [skill, list] of this.gains) {
      const kept = list.filter(([at]) => now - at <= KEEP_MS);
      if (kept.length) this.gains.set(skill, kept);
      else this.gains.delete(skill);
    }
  }
}
