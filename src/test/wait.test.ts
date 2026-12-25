import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMIT_MS, SLOW_MS, Task, type Wait } from "#lib/wait.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** An answer that comes when it is told to. */
function later<T>() {
  let [give, fail] = [(_: T) => {}, () => {}];
  const promise = new Promise<T>((resolve, reject) => ([give, fail] = [resolve, () => reject(new Error("no answer"))]));
  return { work: () => promise, give, fail };
}

describe("waiting for an answer", () => {
  const begin = () => {
    const told: Wait[] = [];
    return { told, task: new Task((w) => told.push(w)), done: vi.fn() };
  };
  const settled = () => vi.advanceTimersByTimeAsync(0);

  it("is busy at once, and over with the answer", async () => {
    const { told, task, done } = begin();
    const { work, give } = later<string>();
    task.run(work, done);
    expect(told).toEqual(["busy"]);
    give("Fern");
    await settled();
    expect(told).toEqual(["busy", "no"]);
    expect(done).toHaveBeenCalledExactlyOnceWith("Fern");
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(told).toHaveLength(2);
  });

  it("is slow after a while, and still takes the answer", async () => {
    const { told, task, done } = begin();
    const { work, give } = later<string>();
    task.run(work, done);
    await vi.advanceTimersByTimeAsync(SLOW_MS);
    expect(told).toEqual(["busy", "slow"]);
    give("Fern");
    await settled();
    expect(told.at(-1)).toBe("no");
    expect(done).toHaveBeenCalledOnce();
  });

  it("fails with what it asked for, or once nobody would wait any longer", async () => {
    const { told, task, done } = begin();
    const [first, second] = [later<string>(), later<string>()];
    task.run(first.work, done);
    first.fail();
    await settled();
    expect(told).toEqual(["busy", "failed"]);
    task.run(second.work, done);
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(told.slice(2)).toEqual(["busy", "slow", "failed"]);
    second.give("too late");
    await settled();
    expect(told).toHaveLength(5);
    expect(done).not.toHaveBeenCalled();
  });

  it("takes the answer to what was asked last, in whatever order they come", async () => {
    const { told, task, done } = begin();
    const [first, second] = [later<string>(), later<string>()];
    task.run(first.work, done);
    task.run(second.work, done);
    second.give("second");
    await settled();
    first.give("first");
    await settled();
    expect(done.mock.calls).toEqual([["second"]]);
    expect(told).toEqual(["busy", "busy", "no"]);
  });

  it("takes none, and says no failure, once it was let go of", async () => {
    const { told, task, done } = begin();
    const [first, second] = [later<string>(), later<string>()];
    task.run(first.work, done);
    task.stop();
    first.give("late");
    task.run(second.work, done);
    task.stop();
    second.fail();
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(done).not.toHaveBeenCalled();
    expect(told).toEqual(["busy", "no", "busy", "no"]);
  });
});
