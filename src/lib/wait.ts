// Waiting for an answer, as every field and button does it: busy at once, slow once that has lasted, failed with a way to
// ask again. Only the answer to what was asked last counts, and none once it was let go of.

import { useEffect, useState } from "react";

export type Wait = "no" | "busy" | "slow" | "failed";

export const waiting = (w: Wait): boolean => w === "busy" || w === "slow";

/** Longer than the first is worth a word, and after the second nobody is kept waiting. */
export const [SLOW_MS, LIMIT_MS] = [4000, 20_000];

export class Task {
  private turn = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly tell: (wait: Wait) => void) {}

  run<T>(work: () => Promise<T>, done: (answer: T) => void) {
    const mine = this.next("busy");
    const end = (wait: Wait, then?: () => void) => {
      if (mine !== this.turn) return;
      this.next(wait);
      then?.();
    };
    this.timers = [setTimeout(() => this.tell("slow"), SLOW_MS), setTimeout(() => end("failed"), LIMIT_MS)];
    work().then(
      (answer) => end("no", () => done(answer)),
      () => end("failed"),
    );
  }

  /** What was asked for is not wanted any more. */
  stop() {
    this.next("no");
  }

  private next(wait: Wait): number {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.tell(wait);
    return ++this.turn;
  }
}

/** `lasting`: what was asked for is wanted also once the button is gone from the page. */
export function useTask(lasting = false): { wait: Wait; run: Task["run"]; stop: () => void } {
  const [wait, setWait] = useState<Wait>("no");
  const [task] = useState(() => new Task(setWait));
  useEffect(() => (lasting ? undefined : () => task.stop()), [task, lasting]);
  return { wait, run: (work, done) => task.run(work, done), stop: () => task.stop() };
}

/** Whether something has been going on for so long that it is worth a word. */
export function useSlow(on: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [on]);
  return on && slow;
}
