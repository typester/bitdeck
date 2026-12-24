import { afterEach, describe, expect, it, vi } from "vitest";

/** The page's address as a browser would hold it, opened at this one. */
async function openedAt(href: string) {
  vi.resetModules();
  const at = new URL(href, "https://deck.test");
  const go = (_: null, __: string, to: string) => void (at.href = new URL(to, at).href);
  let back = () => {};
  vi.stubGlobal("location", at);
  vi.stubGlobal("history", { pushState: vi.fn(go), replaceState: vi.fn(go) });
  vi.stubGlobal("addEventListener", (_: string, heard: () => void) => (back = heard));
  return { at, history: globalThis.history, back: (to: string) => (go(null, "", to), back()), ...(await import("#page.ts")) };
}
afterEach(() => vi.unstubAllGlobals());

describe("the pages' addresses", () => {
  it("are a path each, the map's for one there is no page at", async () => {
    for (const [href, page] of [["/", "map"], ["/race?s=x", "race"], ["/race/", "race"], ["/race.html", "race"], ["/about", "about"], ["/gone", "map"]]) {
      expect([href, (await openedAt(href)).page.get()]).toEqual([href, page]);
    }
  });

  it("keep what a page chose, on coming back to it too", async () => {
    const d = await openedAt("/race?s=old");
    d.remember("race", "?s=new");
    expect(d.at.pathname + d.at.search).toBe("/race?s=new");
    expect(d.history.pushState).not.toHaveBeenCalled();
    d.go("map");
    expect([d.at.pathname + d.at.search, d.page.get()]).toEqual(["/", "map"]);
    // The race goes on behind the map, and leaves its address alone.
    d.remember("race", "?s=newer");
    expect(d.at.pathname + d.at.search).toBe("/");
    d.go("race");
    expect(d.at.pathname + d.at.search).toBe("/race?s=newer");
    d.back("/");
    expect(d.page.get()).toBe("map");
  });
});
