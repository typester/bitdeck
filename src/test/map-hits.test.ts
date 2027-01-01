import { describe, expect, it } from "vitest";
import { under, type Around } from "#map/hits.ts";
import type { Kind } from "#map/kinds.ts";
import type { Held, MapLive } from "#map/live.ts";
import { OTHERS } from "#map/messages.ts";
import { START } from "#map/settings.ts";

const [OX, OX2, FERNS] = [1, 2, 9];
const kind = (key: string, name: string, layer: Kind["layer"], ids: number[]): Kind => ({ key, name, tier: 1, shape: layer === "creatures" ? "square" : "diamond", layer, ids, tag: "" });

/** Marks standing at these places, by kind. */
function standing(runs: [number, [number, number][]][], extra: Partial<Held> = {}): Held {
  const all = runs.flatMap(([, at]) => at);
  let first = 0;
  return {
    data: new Float32Array(all.flatMap(([e, n]) => [e, n, e, n, 0, 0])),
    runs: runs.map(([k, at]) => [k, (first += at.length) - at.length, at.length]),
    ...extra,
  };
}

const none = new Map<number, Held>();
function around(marks: Partial<MapLive["marks"]>, over: Partial<Around> = {}): Around {
  const live = { marks: { creatures: none, resources: none, caves: none, players: none, ...marks } };
  return {
    camera: { e: 100, n: 100, scale: 10 },
    size: { width: 200, height: 200 },
    now: 0,
    settings: START,
    live: live as unknown as MapLive,
    kinds: null,
    picked: [{ kind: kind("c:Ox", "Ox", "creatures", [OX, OX2]), colour: "#ff0000" }, { kind: kind("r:9", "Ferns", "resources", [FERNS]), colour: "#00ff00" }],
    spots: [],
    people: [],
    stars: [],
    ...over,
  };
}
const said = (a: Around, reach = 11) => under(a, 100, 100, reach).hits.map((h) => [h.name, h.count, h.note ?? ""].join(" ").trim());

describe("what lies under a point", () => {
  it("is what is within reach, a kind together, at the nearest of them", () => {
    const creatures = new Map([[14, standing([[OX, [[100.5, 100], [103, 100]]], [OX2, [[100.2, 100]]]])], [9, standing([[OX, [[99.4, 100]]]])]]);
    const pin = under(around({ creatures }), 100, 100, 11);
    expect(pin.hits).toHaveLength(1);
    expect(pin.hits[0]).toMatchObject({ name: "Ox", count: 3 });
    expect(pin.e).toBeCloseTo(100.2);
  });

  it("has somebody watched by their dot, or by a mark of their own", () => {
    const one = { id: "1", name: "Edda", colour: "#123456", at: [100, 100] as [number, number], note: "Online" };
    const icons = under(around({}, { people: [one, { ...one, id: "2", name: "Brannok", figure: ["M4 4h16v16H4z"] }] }), 100, 100, 11).hits.map((h) => h.icon);
    expect(icons).toEqual([{ shape: "circle", colour: "#123456" }, { figure: ["M4 4h16v16H4z"], colour: "#123456" }]);
  });

  it("is the place itself where there is nothing", () => {
    expect(under(around({}), 150, 100, 11)).toEqual({ e: 105, n: 100, hits: [], more: 0 });
  });

  it("has what is in a cave apart from what is outside", () => {
    const at: [number, [number, number][]][] = [[FERNS, [[100, 100]]]];
    expect(said(around({ resources: new Map([[14, standing(at)]]), caves: new Map([[14, standing(at)]]) }))).toEqual(["Ferns 1", "Ferns 1 In a cave"]);
  });

  it("has everybody about by name, while they are shown", () => {
    const players = new Map([[14, standing([[OTHERS, [[100, 100], [100.5, 100]]]], { ids: ["p", "q"], names: ["Edda", ""] })]]);
    const others = (shown: boolean) => ({ settings: { ...START, others: { shown, colour: "#ffffff" } } });
    expect(said(around({ players }, others(true)))).toEqual(["Edda 1", "Player 1"]);
    expect(said(around({ players }, others(false)))).toEqual([]);
  });

  it("begins with a star clicked among the small marks, and with a badge nearer than it", () => {
    const creatures = new Map([[14, standing([[OX, [[100.2, 100]]]])]]);
    const star = (e: number) => ({ stars: [{ name: "Jungle pit", e, n: 100, kept: true }] });
    const badge = { badge: "claim" as const, e: 100.4, n: 100, size: 1, region: 14, name: "A claim" };
    const pin = under(around({ creatures }, star(100.3)), 100, 100, 11);
    expect(pin.hits.map((h) => h.name)).toEqual(["Jungle pit", "Ox"]);
    expect([pin.e, pin.hits[0].icon]).toEqual([100.3, { star: "kept" }]);
    expect(said(around({}, { ...star(101), spots: [badge] }))).toEqual(["A claim 1", "Jungle pit 1"]);
    expect(said(around({}, star(101.2)))).toEqual([]);
  });

  it("begins with the nearest, and counts what there is no row for", () => {
    const spots = Array.from({ length: 8 }, (_, i) => ({ badge: "claim" as const, e: 100 + (8 - i) / 10, n: 100, size: 1, region: 14, name: `Claim ${i}` }));
    const pin = under(around({}, { spots }), 100, 100, 11);
    expect(pin.hits.map((h) => h.name)).toEqual(["Claim 7", "Claim 6", "Claim 5", "Claim 4", "Claim 3", "Claim 2"]);
    expect(pin.more).toBe(2);
  });
});
