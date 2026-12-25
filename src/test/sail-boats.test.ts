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
  /** `slow`: the planner is done with what it was asked only once that is told. */
  async function opened(slow = false) {
    vi.resetModules();
    const asked: { type: string; to: number[]; from: number[]; boat: object; id: number; at: number[] }[] = [];
    let tell: (told: object) => void = () => {};
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    vi.doMock("#sail/worker.ts?worker", () => ({
      default: class {
        postMessage = (a: (typeof asked)[number]) => {
          asked.push(a);
          if (!slow) queueMicrotask(() => tell({ type: "done" }));
        };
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

  it("tells the site of a place asked for, not of a voyage that goes on anyway, which no other page takes up", async () => {
    const { sailing, setMe, asked, settle } = await opened();
    setMe({ id: "7", identity: "0xab", name: "Edda" });
    sailing.here([1, 2], 14);
    const told: string[] = [];
    Object.assign(sailing, { byHand: false, onSail: (to: { name: string }) => told.push(to.name) });
    sailing.follow({ e: 5, n: 6, name: "There" });
    await settle();
    expect(asked[0]).toMatchObject({ type: "sail", from: [1, 2], to: [5, 6], byHand: false });
    expect([told, sailing.voyage.get()?.quiet, kept.has(KEY)]).toEqual([[], true, false]);
    sailing.sailTo({ e: 7, n: 8, name: "Elsewhere" });
    expect([told, sailing.voyage.get()?.quiet, kept.has(KEY)]).toEqual([["Elsewhere"], undefined, true]);
  });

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

  it("gets its way though the boat moves on faster than one is worked out", async () => {
    const { sailing, setMe, asked, settle, tell } = await opened(true);
    setMe({ id: "7", identity: "0x7", name: "Edda" });
    sailing.here([1, 2], 14);
    await vi.waitFor(() => expect(sailing.sailor.get()).not.toBeNull());
    sailing.sailTo({ e: 5, n: 6, name: "There" });
    await settle();
    for (let n = 3; n < 9; n++) sailing.here([1, n], 14);
    expect(asked).toHaveLength(1);
    tell({ type: "way", id: asked[0].id, way: { there: false, seconds: 60 } });
    tell({ type: "done" });
    expect(sailing.voyage.get()?.way).toMatchObject({ seconds: 60 });
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]).toMatchObject({ type: "at", id: asked[0].id, at: [1, 8] });
  });

  it("asks where from for a character signed out and never seen, until they are", async () => {
    const { sailing, setMe, asked, settle } = await opened();
    setMe({ id: "7", identity: "0x7", name: "Edda" });
    sailing.here(null, 14);
    sailing.sailTo({ e: 5, n: 6, name: "There" });
    expect(sailing.picking.get()).toBe(false);
    sailing.here(null, 14, true);
    expect(sailing.picking.get()).toBe(true);
    sailing.end();
    sailing.sailTo({ e: 5, n: 6, name: "There" });
    expect(sailing.picking.get()).toBe(true);
    sailing.here([1, 2], 14);
    expect(sailing.picking.get()).toBe(false);
    await settle();
    expect(asked[0]).toMatchObject({ type: "sail", from: [1, 2] });
  });

  it("has the planner asked one thing at a time, and of each kind the newest alone", async () => {
    const { sailing, asked, settle, tell } = await opened(true);
    sailing.sailTo({ e: 5, n: 6, name: "There" });
    sailing.sailFrom({ e: 1, n: 2, name: "Here" });
    await settle();
    const winds: number[] = [];
    for (let k = 1; k <= 5; k++) {
      sailing.choose({ level: 50 + k });
      void sailing.windOver([0, 0], [k, k], 2, 2).then((d) => winds.push(d.length));
    }
    expect(asked).toHaveLength(1);
    tell({ type: "done" });
    expect(asked.slice(1)).toMatchObject([{ type: "sail", boat: { level: 55 } }]);
    tell({ type: "done" });
    expect(asked.slice(2)).toMatchObject([{ type: "winds", step: [5, 5] }]);
    tell({ type: "winds", id: asked[2].id, degrees: new Float32Array(4) });
    tell({ type: "done" });
    await vi.waitFor(() => expect(winds).toEqual([4]));
    expect(asked).toHaveLength(3);
  });
});
