import { afterEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const kept = (key: string) => JSON.parse(store.get(key) ?? "null") as Record<string, unknown> | null;

/** What a page of the site has, by what it calls itself. */
async function page(own?: string) {
  vi.resetModules();
  const heard: ((e: { key: string }) => void)[] = [];
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal("document", { documentElement: { dataset: own === undefined ? {} : { own } } });
  vi.stubGlobal("window", { addEventListener: (_: string, f: (e: { key: string }) => void) => void heard.push(f) });
  const [map, me] = [await import("#map/settings.ts"), await import("#me.ts")];
  return { ...map, ...me, now: () => map.settings.get(), tell: (key: string) => heard.forEach((f) => f({ key })) };
}
afterEach(() => (vi.unstubAllGlobals(), store.clear()));

const [ONE, TWO] = [{ id: "1", identity: "0x1", name: "Edda" }, { id: "2", identity: "0x2", name: "Brannok" }];
const VIEW = { e: 10, n: 20, scale: 3 };

describe("a page with no name of its own", () => {
  it("keeps everything where it always was", async () => {
    store.set("map:v1", JSON.stringify({ follow: "1", grid: false }));
    const p = await page();
    expect(p.now()).toMatchObject({ follow: "1", grid: false, size: p.START.size });
    p.change({ follow: null, size: 2 });
    p.keepCamera(VIEW);
    p.setMe(ONE);
    expect([...store.keys()].sort()).toEqual(["map:camera:v1", "map:v1", "me:v1"]);
    expect(kept("map:v1")).toEqual({ follow: null, grid: false, size: 2 });
    expect(p.lastCamera()).toEqual(VIEW);
  });
});

describe("a page that names itself", () => {
  it("has a character, whom it goes along with and a view of its own, and the rest as the others have it", async () => {
    const first = await page();
    first.setMe(ONE);
    first.change({ follow: "1", me: "#112233", grid: false });
    first.keepCamera(VIEW);
    const second = await page("second");
    expect([second.me.get(), second.lastCamera()]).toEqual([null, null]);
    expect(second.now()).toMatchObject({ follow: null, me: second.START.me, grid: false });
    second.setMe(TWO);
    second.change({ follow: "2", size: 2 });
    second.keepCamera({ ...VIEW, scale: 9 });
    const again = await page();
    expect([again.me.get(), again.lastCamera()]).toEqual([ONE, VIEW]);
    expect(again.now()).toMatchObject({ follow: "1", me: "#112233", grid: false, size: 2 });
    expect(kept("second:map:v1")).toEqual({ follow: "2" });
  });

  it("hears of what another window chose, but for what is that one's alone", async () => {
    const second = await page("second");
    second.change({ follow: "2" });
    store.set("map:v1", JSON.stringify({ follow: "1", wind: true }));
    second.tell("map:v1");
    expect(second.now()).toMatchObject({ follow: "2", wind: true });
  });
});
