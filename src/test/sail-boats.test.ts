import { afterEach, describe, expect, it, vi } from "vitest";
import { boatsOf } from "#sail/sailor.ts";

const [OCEAN, OPEN] = [[3, 23], [4, 26]];
const row = (over: object) => ({ id: 1, name: "Clipper", affected_by_wind: 1, speed: [], ...over });

describe("the boats there are", () => {
  it("are what the wind moves, the slowest first, by either relay's names for the water", () => {
    const boats = boatsOf([
      row({ id: 2, name: "Clipper", speed: [{ surface_type: "Ocean", speed: 23 }, { surface_type: "OceanBiome", speed: 26 }] }),
      row({ id: 3, name: "Raft", affected_by_wind: 0.5, speed: [{ surface_type: "ocean", speed: 12 }, { surface_type: "oceanbiome", speed: 14 }] }),
      row({ id: 4, name: "Cart", affected_by_wind: 0, speed: [{ surface_type: "Ground", speed: 9 }] }),
      row({ id: 5, name: "Fisherman's Skiff", speed: [{ surface_type: "Ocean", speed: 99 }] }),
      row({ id: 6, name: "Balloon", speed: [{ surface_type: "Ground", speed: 5 }] }),
    ]);
    expect(boats).toEqual([
      { id: 3, name: "Raft", ocean: 12, open: 14, wind: 0.5 },
      { id: 2, name: "Clipper", ocean: OCEAN[1], open: OPEN[1], wind: 1 },
    ]);
  });
});

describe("the voyage kept in this browser", () => {
  const kept = new Map<string, string>();
  const KEY = "sail:voyage:v1";
  async function opened() {
    vi.resetModules();
    const asked: { type: string; to: number[]; from: number[]; boat: object; id: number; at: number[] }[] = [];
    let tell: (told: object) => void = () => {};
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    vi.doMock("#sail/worker.ts?worker", () => ({
      default: class {
        postMessage = (a: (typeof asked)[number]) => asked.push(a);
        set onmessage(heard: (e: object) => void) {
          tell = (data) => heard({ data });
        }
      },
    }));
    const boats = [{ id: 1, name: "Skiff (I)", ocean: 17, open: 17, wind: 1 }, { id: 2, name: "Clipper (I)", ocean: 23, open: 26, wind: 1 }, { id: 3, name: "Clipper (III)", ocean: 27, open: 31, wind: 2 }];
    vi.doMock("#sail/sailor.ts", () => ({ readBoats: async () => boats, readSailor: async () => ({ level: 62, boost: 1.05, has: [1, 2], aboard: null }) }));
    const { sailing } = await import("#sail/sailing.ts");
    const { setMe } = await import("#me.ts");
    const settle = () => vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
    return { sailing, setMe, asked, settle, tell: (told: object) => tell(told) };
  }
  afterEach(() => (vi.unstubAllGlobals(), vi.doUnmock("#sail/worker.ts?worker"), vi.doUnmock("#sail/sailor.ts"), kept.clear()));

  it("goes on after the page is opened again, until it is ended or over", async () => {
    const one = await opened();
    one.sailing.sailTo({ e: 5, n: 6, name: "There" });
    expect(one.sailing.picking.get()).toBe(true);
    one.sailing.sailFrom({ e: 1, n: 2, name: "Here" });
    await one.settle();
    expect(one.asked[0]).toMatchObject({ type: "sail", from: [1, 2], to: [5, 6], boat: { ocean: 23, open: 26, wind: 1, level: 50, boost: 1 } });
    const two = await opened();
    await two.settle();
    expect(two.asked[0]).toMatchObject({ type: "sail", from: [1, 2], to: [5, 6] });
    two.tell({ type: "way", id: two.asked[0].id, way: { there: true } });
    expect([kept.has(KEY), two.sailing.voyage.get()?.way]).toEqual([false, { there: true }]);
    two.sailing.end();
    expect((await opened()).sailing.voyage.get()).toBeNull();
  });

  it("is in the best boat a character has, with their own skill, and from where they are", async () => {
    const { sailing, setMe, asked, settle } = await opened();
    setMe({ id: "7", identity: "0x7", name: "Edda" });
    sailing.sailTo({ e: 5, n: 6, name: "There" });
    expect(sailing.picking.get()).toBe(false);
    sailing.here([1, 2], 14);
    await settle();
    await vi.waitFor(() => expect(asked.at(-1)).toMatchObject({ type: "sail", from: [1, 2], boat: { ocean: 23, level: 62, boost: 1.05 } }));
    sailing.choose({ boat: 3 });
    expect(asked.at(-1)).toMatchObject({ boat: { ocean: 27, open: 31, wind: 2 } });
  });
});
