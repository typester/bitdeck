import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filesIn, shouldReload, versionIn, watchVersion } from "#version.ts";

const PAGE = `<link rel="icon" href="data:image/svg+xml,x" /><script type="module" crossorigin src="/assets/index-B.js"></script>
<link rel="stylesheet" crossorigin href="/assets/index-B.css">`;

describe("versionIn", () => {
  it("takes a version and nothing else", () => {
    expect(versionIn('{"version":"2026-12-22T16:00:00.000Z"}')).toBe("2026-12-22T16:00:00.000Z");
    expect(versionIn("<!doctype html><title>Sign in</title>")).toBeNull();
    expect(versionIn('{"version":3}')).toBeNull();
    expect(versionIn("null")).toBeNull();
    expect(versionIn("")).toBeNull();
  });
});

describe("filesIn", () => {
  it("finds the script and the styles", () => {
    expect(filesIn(PAGE)).toEqual(["/assets/index-B.js", "/assets/index-B.css"]);
  });
});

describe("shouldReload", () => {
  it("reloads for another version, once in a while for the same one", () => {
    expect(shouldReload("a", "b", null, 0)).toBe(true);
    expect(shouldReload("a", "a", null, 0)).toBe(false);
    expect(shouldReload("a", null, null, 0)).toBe(false);
    expect(shouldReload("a", "b", { version: "b", at: 0 }, 60_000)).toBe(false);
    expect(shouldReload("a", "b", { version: "b", at: 0 }, 200_000)).toBe(true);
    expect(shouldReload("a", "c", { version: "b", at: 0 }, 60_000)).toBe(true);
  });
});

describe("watchVersion", () => {
  const reload = vi.fn();
  let answer: (url: string) => Promise<unknown>;
  let typing = false;

  beforeEach(() => {
    vi.useFakeTimers();
    typing = false;
    reload.mockClear();
    const store = new Map<string, string>();
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
    vi.stubGlobal("location", { reload });
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    vi.stubGlobal("fetch", vi.fn((url: string) => answer(url)));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60_000);
  const text = (body: string, ok = true) => Promise.resolve({ ok, text: () => Promise.resolve(body) });
  /** A new build's answers, but for what `not` says is not there. */
  const build = (not?: string) => (url: string) =>
    text(url === "/version.json" ? '{"version":"b"}' : url === "/" ? PAGE : "x", url !== not);

  it("stays through a dead network, a redirect, some other page and an error", async () => {
    watchVersion("a", () => typing);
    for (const bad of [
      () => Promise.reject(new TypeError("offline")),
      () => Promise.resolve({ ok: false, status: 0, type: "opaqueredirect", text: () => Promise.resolve("") }),
      () => Promise.resolve({ ok: true, text: () => Promise.resolve("<!doctype html>") }),
      () => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('{"version":"b"}') }),
    ]) {
      answer = bad;
      await minutes(1);
    }
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(reload).not.toHaveBeenCalled();
  });

  it("stays when the new page or its script is not up yet, and goes on once it is", async () => {
    watchVersion("a", () => typing);
    for (const not of ["/", "/assets/index-B.js"]) {
      answer = build(not);
      await minutes(1);
    }
    expect(reload).not.toHaveBeenCalled();
    answer = build();
    await minutes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads for a new build within a minute, and not again at once if the old one came back", async () => {
    answer = build();
    watchVersion("a", () => typing);
    await minutes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    await minutes(2);
    expect(reload).toHaveBeenCalledTimes(1);
    await minutes(2);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("waits while something is typed", async () => {
    answer = build();
    typing = true;
    watchVersion("a", () => typing);
    await minutes(2);
    expect(reload).not.toHaveBeenCalled();
    typing = false;
    await minutes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
