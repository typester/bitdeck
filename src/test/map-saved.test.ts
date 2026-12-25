import { afterEach, describe, expect, it, vi } from "vitest";
import { toToken } from "#lib/token.ts";

/** The places as a browser has them that kept this before. */
async function browser(held?: string) {
  vi.resetModules();
  const store = new Map(held === undefined ? [] : [["places:v1", held]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  vi.stubGlobal("location", new URL("https://deck.test/race?s=x#y"));
  const s = await import("#map/saved.ts");
  return { ...s, held: () => store.get("places:v1"), names: () => s.saved.get().map(s.nameOf), waiting: () => s.offered.get().map(s.nameOf) };
}
afterEach(() => vi.unstubAllGlobals());

const PIT = { name: "Jungle pit", e: 3210, n: 4567 };
const [A, B, C] = ["A", "B", "C"].map((name, i) => ({ name, e: 100 * (i + 1), n: 50 }));

describe("the places in a text", () => {
  it("are the game's own links, north first, with a name where there is one", async () => {
    const { placesIn } = await browser();
    expect(placesIn("(coord=4567,3210)")).toEqual([{ ...PIT, name: "" }]);
    expect(placesIn("Yagi at (coord=6620, 8850), then [Jungle pit](coord=4567,3210) and (coord=6620,8850) again")).toEqual([{ name: "", e: 8850, n: 6620 }, PIT]);
  });

  it("are two numbers alone too", async () => {
    const { placesIn } = await browser();
    for (const text of ["4567, 3210", " 4567 3210\n", "(4567, 3210)", "N 4567.2 / E 3209.6", "N: 4567, E: 3210.", "4567n 3210e"]) expect([text, placesIn(text)]).toEqual([text, [{ ...PIT, name: "" }]]);
  });

  it("are none in anything else, nor outside the world", async () => {
    const { placesIn } = await browser();
    const others = ["", "Jungle pit", "4567", "1, 2, 3", "4,567, 3,210", "-4567, 3210", "4567, -3210", "20000, 3210", "(coord=0,3210)", "(item=46,38)", "E 3210, N 4567", "4567-3210", "sold 4567 for 3210"];
    for (const text of others) expect([text, placesIn(text)]).toEqual([text, []]);
  });
});

describe("kept elsewhere than in the browser", () => {
  it("each change is told with what was there before, and a link leads where that says", async () => {
    const s = await browser(JSON.stringify([A]));
    const told: [string[], string[]][] = [];
    s.keptBy({ keep: (now, before) => told.push([now.map(s.nameOf), before.map(s.nameOf)]), ordered: false, site: "https://other.test" });
    expect(s.names()).toEqual([]);
    s.saved.set(s.clean([{ ...B, fixed: true }, { ...B, name: "Again" }, { name: "Nowhere", e: 90_000, n: 50 }]));
    expect(s.saved.get()).toEqual([{ ...B, fixed: true }]);
    s.save(C);
    expect(s.saved.get()[0].fixed).toBe(true);
    s.save({ ...C, name: "Sea" });
    s.forget({ ...C });
    expect(told).toEqual([[["B", "C"], ["B"]], [["B", "Sea"], ["B", "C"]], [["B"], ["B", "Sea"]]]);
    expect(s.held()).toBe(JSON.stringify([A]));
    expect(s.linkTo([B])).toMatch(/^https:\/\/other\.test\/#p=/);
  });
});

describe("the places kept", () => {
  it("are there when the browser comes back, under their last names", async () => {
    const first = await browser();
    first.save(PIT);
    first.save({ name: "  Home  ", e: 9195.4, n: 6904.5 });
    first.save({ ...PIT, name: "T8 pit" });
    expect(first.saved.get()).toEqual([{ ...PIT, name: "T8 pit" }, { name: "Home", e: 9195, n: 6905 }]);
    expect((await browser(first.held())).names()).toEqual(["T8 pit", "Home"]);
  });

  it("are called by their coordinates without a name", async () => {
    const { save, names } = await browser();
    save({ ...PIT, name: " " });
    expect(names()).toEqual(["4567, 3210"]);
  });

  it("are none where what was kept cannot be read, and the good ones of some", async () => {
    for (const held of ["", "{", "null", "7", '{"name":"A"}']) expect((await browser(held)).saved.get()).toEqual([]);
    expect((await browser(JSON.stringify([null, 5, { name: 5, e: 1, n: 1 }, { name: "Away", e: 1e9, n: 5 }, { name: "Nowhere", e: null, n: 5 }, A]))).saved.get()).toEqual([A]);
  });

  it("are a thousand at most, of however many a link holds", async () => {
    const { offer, waiting } = await browser();
    offer(Array.from({ length: 200_000 }, (_, i) => ({ name: "x".repeat(100), e: 1 + (i % 12_000), n: 1 + Math.floor(i / 12_000) })));
    expect(waiting()).toHaveLength(1000);
    expect(waiting()[0]).toHaveLength(60);
  });

  it("move in front of another or to the end, and come back where they were", async () => {
    const { saveAll, move, keyOf, forget, putBack, names } = await browser();
    saveAll([A, B, C]);
    move(keyOf(C), keyOf(A));
    expect(names()).toEqual(["C", "A", "B"]);
    move(keyOf(C), null);
    expect(names()).toEqual(["A", "B", "C"]);
    for (const [key, before] of [[keyOf(A), keyOf(A)], ["1,1", null], [keyOf(A), "1,1"]] as const) move(key, before);
    expect(names()).toEqual(["A", "B", "C"]);
    forget(B);
    expect(names()).toEqual(["A", "C"]);
    putBack(B, 1);
    expect(names()).toEqual(["A", "B", "C"]);
  });
});

describe("places from elsewhere", () => {
  it("wait to be kept, beside those that wait already", async () => {
    const { offer, save, saveAll, saved, names, waiting } = await browser();
    save(A);
    offer([{ ...A, name: "Theirs" }, B]);
    offer([C]);
    offer([]);
    expect([names(), waiting()]).toEqual([["A"], ["C", "B"]]);
    save({ ...C, name: "Mine" });
    expect([names(), waiting()]).toEqual([["A", "Mine"], ["B"]]);
    saveAll([{ ...A, name: "Theirs" }, B]);
    expect([names(), waiting()]).toEqual([["A", "Mine", "B"], []]);
    expect(saved.get()).toHaveLength(3);
  });

  it("come by a link behind its #, which holds their names as they are", async () => {
    const { linkTo, placesOf } = await browser();
    const all = [PIT, { ...A, name: "" }, { ...B, name: "For\u00eat (r14) & 100% + #1?" }];
    const link = new URL(linkTo(all));
    expect([link.origin, link.pathname, link.search]).toEqual(["https://deck.test", "/", ""]);
    expect(link.hash).toMatch(/^#p=[\w-]+$/);
    expect(placesOf(link.hash)).toEqual(all);
  });

  it("are none in any other address", async () => {
    const { placesOf } = await browser();
    const tokens = ["", "%", "x", "_____", ...[5, null, [], { v: 2, p: [["A", 1, 1]] }, { v: 1, p: "A" }, { v: 1, p: [["A"], "A", [1, 1, 1], ["Away", 1e6, 1]] }].map(toToken)];
    for (const hash of ["", "#", "#x", "#q=1", ...tokens.map((t) => `#p=${t}`)]) expect([hash, placesOf(hash)]).toEqual([hash, []]);
  });
});
