import { beforeEach, describe, expect, it, vi } from "vitest";
import { leastScale, regionAt, regionsIn, toScreen, toTiles, zoomed, type Camera } from "#map/camera.ts";
import { gridAlpha, lodFor, whereTo } from "#map/hex.ts";
import { finder, kindsOf } from "#map/kinds.ts";
import { guessed, nextNear, planOf } from "#map/limits.ts";
import type { Places, Waystone, Whereabouts } from "#map/messages.ts";
import { claimsIn, levelOf, spotsAt } from "#map/spots.ts";
import { ago, statusOf } from "#map/status.ts";
import { energy } from "#map/warp.ts";

describe("tiles", () => {
  it("are drawn one by one close in, and by powers of two further out", () => {
    expect([128, 3, 2.9, 1, 0.5, 0.1].map(lodFor)).toEqual([1, 1, 4, 8, 16, 128]);
    expect([2, 9, 16, 23, 100].map(gridAlpha)).toEqual([0.25, 0, 0.25, 0.5, 0.5]);
  });

  it("are counted as the hexagons lie: a step north is shorter than one east", () => {
    expect(whereTo(0, 0, 100, 0)).toBe("100 tiles E");
    expect(whereTo(0, 0, 0, 100)).toBe("87 tiles N");
    expect(whereTo(0, 0, -3, -3)).toBe("4.0 tiles SW");
    expect(whereTo(0, 0, 2000, -2000)).toBe("2,646 tiles SE");
  });
});

describe("the view", () => {
  const size = { width: 800, height: 600 };
  const camera: Camera = { e: 9200, n: 6900, scale: 4 };

  it("has the same place under a point there and back", () => {
    const [e, n] = toTiles(camera, size, 123, 456);
    const [x, y] = toScreen(camera, size, e, n);
    expect(x).toBeCloseTo(123);
    expect(y).toBeCloseTo(456);
    expect(toTiles(camera, size, 400, 0)[1]).toBeGreaterThan(6900);
  });

  it("zooms about a point, between a tile's largest and all the regions in sight", () => {
    const before = toTiles(camera, size, 700, 100);
    const closer = zoomed(camera, size, 700, 100, 2, 0.1);
    expect(closer.scale).toBe(8);
    toTiles(closer, size, 700, 100).forEach((v, i) => expect(v).toBeCloseTo(before[i]));
    expect(zoomed(camera, size, 0, 0, 1000, 0.1).scale).toBe(128);
    const least = leastScale(size, 2560);
    expect(zoomed(camera, size, 0, 0, 1e-6, least).scale).toBe(least);
    // From further out than that, as in a window since made smaller, it goes no further.
    expect(zoomed({ ...camera, scale: least / 2 }, size, 0, 0, 0.5, least).scale).toBe(least / 2);
  });

  it("touches the regions it reaches into", () => {
    const open = [7, 8, 9, 12, 13, 14, 17, 18, 19];
    expect(regionsIn(camera, size, open, 5, 2560)).toEqual([14]);
    expect(regionsIn({ e: 7690, n: 5130, scale: 4 }, size, open, 5, 2560)).toEqual([8, 9, 13, 14]);
    expect([regionAt(9200, 6900, 5, 2560), regionAt(0, 0, 5, 2560)]).toEqual([14, 1]);
  });
});

describe("a teleport's energy", () => {
  // Some by hand and some from the server's sums. A stone's small hex there is axial.
  const stone = (x: number, z: number) => ({ e: (x + z / 2) / 3, n: z / 3 });
  const from = (x: number, z: number): [number, number] => [x / 3000, z / 3000];

  it("is a step more each 400 large tiles, landing a small hex east of the stone", () => {
    const cost = ([x, z]: number[]) => energy([0, 0], stone(x, z));
    expect([[1197, 0], [1200, 0], [1203, 0], [0, 1200], [0, 1203], [0, 0], [3, 0]].map(cost)).toEqual([1, 1, 2, 1, 2, 0, 1]);
  });

  it("is what the server reckons for the game's own towns", () => {
    const towns = [[16983, 18935], [18417, 19037], [17286, 20195], [15678, 20465]].map(([x, z]) => stone(x, z));
    expect(towns.map((t) => energy(from(30_000_000, 18_000_000), t))).toEqual([4, 3, 4, 5]);
    expect(towns.map((t) => energy(from(25_000_000, 21_000_001), t))).toEqual([3, 4, 3, 1]);
    expect(towns.map((t) => energy(from(16_000_000, 19_500_500), t))).toEqual([9, 11, 10, 9]);
  });
});

describe("the kinds of resource a region shows whole", () => {
  const alone = (...ids: number[]) => ids.map((id) => ({ id, group: null }));
  const counts: Record<number, number> = { 1: 30_000, 2: 25_000, 3: 100, 4: Infinity, 6: 40_000, 7: 5 };
  const plan = (kinds: Parameters<typeof planOf>[0]) => planOf(kinds, (k) => counts[k]);

  it("are the first in the list that fit, and one that does not keeps none after it out", () => {
    expect(plan(alone(1, 2, 3, 4))).toEqual({ whole: [1, 3], over: [2, 4], unknown: [] });
    expect(plan(alone(5, 3))).toEqual({ whole: [3], over: [], unknown: [5] });
  });

  it("are a group's together where its first is, the fewest first, and one picked twice once", () => {
    const grouped = [{ id: 6, group: "g" }, ...alone(1, 7), { id: 7, group: "g" }];
    expect(plan(grouped)).toEqual({ whole: [7, 6], over: [1], unknown: [] });
  });

  it("are guessed from a square before they are asked for", () => {
    expect(guessed(10_380, 2560)).toBe(425_165);
    expect(guessed(0, 2560)).toBe(0);
  });

  it("are looked for in another square once the view has been a while away from it", () => {
    const first = nextNear(null, 1000, 1000, 0);
    expect(first.square).toEqual({ e: 1000, n: 1000, half: 200 });
    expect(nextNear(first, 1050, 1050, 10)).toBe(first);
    const away = nextNear(first, 1150, 1000, 20);
    expect(away).toEqual({ square: first.square, since: 20 });
    expect(nextNear(away, 1160, 1000, 1000)).toBe(away);
    expect(nextNear(away, 1000, 1000, 2000)).toEqual(first);
    expect(nextNear(away, 1160, 1000, 1520).square.e).toBe(1160);
  });
});

describe("the kinds to pick", () => {
  const kinds = kindsOf({
    enemies: [[1, "Male Cervus", 3, true], [2, "Female Cervus", 3, true], [3, "Ox", 5, true], [4, "Jakyl", 1, false]],
    resources: [[1, "Pine", 1, "Tree"], [2, "Oak", 1, "Tree"], [3, "Big Pine", 2, "Tree"], [4, "Meteor", -1, "Hexite Meteor"], [5, "Small Meteor", -1, "Hexite Meteor"]],
  });

  it("have an animal's sexes as one, the highest tier first, then the monsters", () => {
    expect(kinds.creatures.map((k) => [k.name, k.shape, k.ids])).toEqual([["Ox", "square", [3]], ["Cervus", "square", [1, 2]], ["Jakyl", "triangle", [4]]]);
  });

  it("have groups of one tier and sort where there are two or more", () => {
    expect(kinds.groups.map((k) => [k.key, k.name, k.ids])).toEqual([["g:-1:Hexite Meteor", "Hexite Meteor", [4, 5]], ["g:1:Tree", "T1 Tree", [1, 2]]]);
  });

  it("are found by words in their name or sort, one or many, and by tier", () => {
    const all = [...kinds.groups, ...kinds.resources];
    const found = (typed: string) => all.filter(finder(typed)).map((k) => k.name);
    expect(found("t1 trees")).toEqual(["T1 Tree", "Oak", "Pine"]);
    expect(found("Tier 1 tree")).toEqual(found("t1 trees"));
    expect(found("big")).toEqual(["Big Pine"]);
    expect(found("meteors small")).toEqual(["Small Meteor"]);
    expect(kindsOf({ enemies: [], resources: [[1, "Blueberry Bush", 1, "Berry"]] }).resources.filter(finder("berries"))).toHaveLength(1);
  });

  it("have a row a sort that comes in many tiers, one kind alone or all of a tier, in an order of their own", () => {
    const tiers = (tag: string, from: number, to: number, first: number) => Array.from({ length: to - from + 1 }, (_, i): [number, string, number, string] => [first + i, `${tag} ${from + i}`, from + i, tag]);
    const { sorts } = kindsOf({ enemies: [], resources: [...tiers("Zeal", 1, 5, 100), ...tiers("Sand", 2, 10, 200), ...tiers("Tree", 1, 10, 300), [400, "Old Tree", 7, "Tree"], ...tiers("Dungeon", 1, 10, 500), ...tiers("Salt", 1, 2, 600)] });
    expect(sorts.map((s) => [s.name, s.tiers.filter(Boolean).length, s.first])).toEqual([["Tree", 10, true], ["Sand", 9, true], ["Zeal", 5, true]]);
    expect([sorts[0].tiers[6]!.key, sorts[0].tiers[5]!.key, sorts[1].tiers[0]]).toEqual(["g:7:Tree", "r:305", null]);
  });

  it("keep a creature's name from a resource's of the same number", () => {
    expect([kinds.names.creatures.get(1), kinds.names.resources.get(1)]).toEqual(["Cervus", "Pine"]);
  });
});

describe("the badges", () => {
  const stone = (claim: string, over: Partial<Waystone> = {}): Waystone => ({ name: claim, claim, town: false, receives: true, kind: "Destination Waystone", e: 0, n: 0, ...over });
  const all: Places[] = [
    {
      region: 14,
      places: [
        { id: "1", kind: "claim", name: "Test Harbor", e: 1, n: 1, services: ["Bank", "Regional Bank", "Market"] },
        { id: "2", kind: "claim", name: "Quiet Farm", e: 2, n: 2, services: [] },
        { id: "3", kind: "ruins", name: "Testleaf", e: 3, n: 3, services: ["Regional Bank", "Market"] },
        { id: "4", kind: "cave", name: "Test Cave", e: 4, n: 4, services: [] },
        { id: "5", kind: "dungeon", name: "Test Dungeon", e: 5, n: 5, services: [] },
      ],
      stones: [stone("1"), stone("2"), stone("3", { town: true }), stone("5", { receives: false })],
      banks: [{ name: "Test Harbor", e: 1, n: 1 }],
    },
  ];
  const shown = { places: ["claim", "dungeon"] as const, stones: true, banks: true };
  const at = (scale: number, over = {}) => spotsAt(levelOf(scale), all, { ...shown, places: [...shown.places], ...over }, new Set(["1"])).map((s) => `${s.badge} ${s.name}`);

  it("are listed as claims with the stone one lands at: the players', and the towns with a market", () => {
    const more = [...all, { region: 9, places: [{ id: "6", kind: "claim" as const, name: "Far Farm", e: 1, n: 1, services: [], tier: 3 }], stones: [stone("6", { receives: false })], banks: [] }];
    expect(claimsIn(more).map((c) => [c.region, c.name, c.tier, c.stone?.claim])).toEqual([[14, "Test Harbor", undefined, "1"], [14, "Quiet Farm", undefined, "2"], [14, "Testleaf", undefined, "3"], [9, "Far Farm", 3, undefined]]);
  });

  it("are the market towns alone from far out", () => {
    expect(at(0.1)).toEqual(["market Test Harbor", "market Testleaf"]);
  });

  it("have the other claims and what can be warped to over a region, a farm as a dot", () => {
    expect(at(0.5)).toEqual(["market Test Harbor", "claim Quiet Farm", "market Testleaf", "dungeon Test Dungeon", "warp Destination Waystone", "warp Destination Waystone"]);
    expect(spotsAt(1, all, { ...shown, places: ["claim"] }, new Set()).find((s) => s.name === "Quiet Farm")!.size).toBeLessThan(0.5);
  });

  it("are all there close in, a stone by whether the character can go there", () => {
    expect(at(2).filter((s) => /Waystone|Bank/.test(s))).toEqual(["bank Regional Bank", "warp Destination Waystone", "stand Destination Waystone", "warp Destination Waystone", "far Destination Waystone"]);
    expect(at(2, { places: [], stones: false, banks: false })).toEqual(["market Test Harbor", "market Testleaf"]);
  });
});

describe("a character watched", () => {
  const from = { at: [0, 0] as [number, number], region: 14, regionName: (r: number) => `Region ${r}` };
  const there = (over: Partial<Whereabouts> = {}): Whereabouts => ({ id: "7", region: 14, online: true, path: [100, 0, 100, 0, 0, 0], inside: false, toward: null, sought: false, ...over });
  const text = (w: Whereabouts | undefined, last: { e: number; n: number; at: number } | null = null) => statusOf(w, last, from, 0, 10 * 60_000).text;

  it("is so far away, inside, or in another region", () => {
    expect(text(there())).toBe("Online · 100 tiles E");
    expect(text(there({ inside: true }))).toBe("Online · Inside");
    expect(text(there({ region: 9 }))).toBe("Online · Region 9 · 100 tiles E");
    expect(text(there({ path: null }))).toBe("Online");
    expect(text(undefined)).toBe("");
  });

  it("is where they were last seen, inside where no way out is known", () => {
    const seen = { e: 5, n: 6, at: 60_000 };
    expect(statusOf(there({ inside: true, path: null }), seen, from, 0, 0)).toMatchObject({ at: [5, 6], inside: true, away: false });
    expect(statusOf(there({ path: null }), seen, from, 0, 0).at).toBeNull();
  });

  it("is where they were last seen once signed out, or else where the relays have them sign out", () => {
    const away = there({ online: false });
    expect(statusOf(away, { e: 5, n: 6, at: 60_000 }, from, 0, 10 * 60_000)).toEqual({ at: [5, 6], inside: false, away: true, text: "Offline · 9 min ago" });
    expect(statusOf(away, null, from, 0, 0)).toEqual({ at: [100, 0], inside: false, away: true, text: "Offline" });
    expect(statusOf({ ...away, path: null }, null, from, 0, 0).at).toBeNull();
    expect([10_000, 3 * 3600_000, 72 * 3600_000].map(ago)).toEqual(["just now", "3 h ago", "3 d ago"]);
  });
});

describe("what was chosen", async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  const s = await import("#map/settings.ts");
  const keys = () => s.settings.get().picks.map((p) => p.key);
  beforeEach(() => s.change({ ...s.START, picks: ["a", "b", "c"].map((key) => ({ key, colour: "#ffffff", shown: true })) }));

  it("is put in front of another, or last", () => {
    s.move("c", "a");
    expect(keys()).toEqual(["c", "a", "b"]);
    s.move("c", null);
    expect(keys()).toEqual(["a", "b", "c"]);
    s.move("gone", "a");
    s.move("b", "b");
    expect(keys()).toEqual(["a", "b", "c"]);
  });

  it("is hidden with its colour kept, and taken off only by hand", () => {
    s.recolour("a", "#123456");
    s.toggle("a");
    expect(s.settings.get().picks[0]).toEqual({ key: "a", colour: "#123456", shown: false });
    s.toggle("d");
    expect(s.settings.get().picks[3]).toMatchObject({ key: "d", shown: true });
    s.drop("a");
    expect(keys()).toEqual(["b", "c", "d"]);
    expect(JSON.parse(kept.get("map:v1")!).picks).toHaveLength(3);
  });

  it("is kept alone, apart from what nobody ever changed", () => {
    kept.clear();
    s.change({ grid: false });
    s.toggle("a");
    expect(Object.keys(JSON.parse(kept.get("map:v1")!))).toEqual(["grid", "picks"]);
  });

  it("lets go of one followed who is no longer tracked, and tracks nobody twice", () => {
    const person = { id: "9", identity: "0x9", name: "Edda" };
    s.track(person);
    s.retrack("9", { shown: false });
    s.track(person);
    expect(s.settings.get().tracked).toMatchObject([{ id: "9", shown: true }]);
    const at = { e: 1, n: 2, at: 3 };
    s.change({ follow: "9", seen: { 9: at, 7: at } });
    s.untrack("9");
    expect(s.settings.get()).toMatchObject({ tracked: [], follow: null });
    expect(s.settings.get().seen).toEqual({ 7: at });
  });
});
