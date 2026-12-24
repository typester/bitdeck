import { beforeEach, describe, expect, it } from "vitest";
import type { Marks } from "#map/messages.ts";
import { stoodOn } from "#map/people.ts";
import { readPlaces, wayOut } from "#map/places.ts";
import { Mover, RegionState } from "#map/region.ts";
import { reader, tagReader } from "#map/rows.ts";
import { creature, moving, rows, SHAPES, standing } from "./map.ts";

const [OX, YAGI] = [1, 2];
let now: number;
let region: RegionState;

/** Each mark's kind and where it is headed. */
const seen = ({ data, runs }: Marks) => runs.flatMap(([kind, first, count]) => Array.from({ length: count }, (_, i) => [kind, data[(first + i) * 6 + 2], data[(first + i) * 6 + 3]]));
const none: ReadonlySet<string> = new Set();

beforeEach(() => {
  now = 100;
  region = new RegionState(SHAPES, () => now);
  region.pick(new Set([OX, YAGI]));
});

describe("a row", () => {
  it("is read by its columns' names, in either relay's form", () => {
    const read = reader(SHAPES.location_state.shape, ["x", "entity_id"]);
    expect(read(["9", "0", 12, 15, 1])).toEqual([12, "9"]);
    expect(read({ entity_id: "9", chunk_index: "0", x: 12, z: 15, dimension: 1 })).toEqual([12, "9"]);
    expect(() => reader(SHAPES.location_state.shape, ["gone"])).toThrow("No column gone");
  });

  it("gives an enum's number, however it is told", () => {
    const kind = tagReader(SHAPES.enemy_mob_monitor_state.shape, "enemy_type");
    expect([["1", [2, []]], { entity_id: "1", enemy_type: { Yagi: [] } }, ["1", 2]].map(kind)).toEqual([2, 2, 2]);
  });
});

describe("what a character has stood on", () => {
  it("is told alike by both relays, whose names for a state are not", () => {
    const small = { ...SHAPES, knowledge_claim_state: { ...SHAPES.knowledge_claim_state, shape: JSON.parse(JSON.stringify(SHAPES.knowledge_claim_state.shape).toLowerCase()) } };
    const byColumn = ["7", [["1", [2, []]], ["2", [1, []]], ["3", [2, []]]]];
    const byName = { entity_id: "7", entries: [{ entity_id: "1", state: { acquired: {} } }, { entity_id: "2", state: { discovered: {} } }, { entity_id: "3", state: { acquired: {} } }] };
    expect([stoodOn(SHAPES, [rows("knowledge_claim_state", [byColumn])]), stoodOn(small, [rows("knowledge_claim_state", [byName])])]).toEqual([["1", "3"], ["1", "3"]]);
    expect(stoodOn(SHAPES, [])).toBeNull();
  });
});

describe("what moves in a region", () => {
  it("is where it was last told, a creature at its herd's place until then", () => {
    region.first([rows("enemy_mob_monitor_state", [creature("a", OX, 10, 20), creature("b", YAGI, 30, 40), creature("c", OX, 5, 5, 7)]), rows("mobile_entity_state", [moving("b", 31, 41)])], "moving");
    expect(seen(region.creatureMarks())).toEqual([[OX, 10, 20], [YAGI, 31, 41]]);
    expect([...region.tally.creatures]).toEqual([[OX, 1], [YAGI, 1]]);
  });

  it("glides from where it is drawn, for as long as the last step took", () => {
    const m = new Mover(0, 0, now);
    now += 1;
    m.to(10, 0, now);
    expect(m.at(now + 0.5)).toEqual([5, 0]);
    m.to(10, 10, now + 0.5);
    expect(m.path.slice(0, 4)).toEqual([5, 0, 10, 10]);
    m.to(0, 0, now + 60);
    expect(m.path[5]).toBe(1.5);
  });

  it("goes on gliding after the connection began again", () => {
    const told = (e: number) => [rows("enemy_mob_monitor_state", [creature("a", OX, 0, 0)]), rows("mobile_entity_state", [moving("a", e, 0)])];
    region.first(told(10), "moving");
    now += 1;
    region.first(told(20), "moving");
    expect([...region.creatureMarks().data.slice(0, 4)]).toEqual([10, 0, 20, 0]);
    region.first([], "moving");
    expect(region.creatureMarks().runs).toEqual([]);
    expect(region.tally.creatures.size).toBe(0);
  });

  it("comes and goes with its rows; one deleted and put back has only moved", () => {
    region.first([rows("enemy_mob_monitor_state", [creature("a", OX, 0, 0), creature("b", OX, 1, 1)]), rows("mobile_entity_state", [moving("a", 2, 2), moving("b", 3, 3)])], "moving");
    region.change([rows("mobile_entity_state", [moving("a", 4, 4)], [moving("a", 2, 2)])]);
    region.change([rows("enemy_mob_monitor_state", [], [creature("b", OX, 1, 1)])]);
    expect(seen(region.creatureMarks())).toEqual([[OX, 4, 4]]);
    expect([...region.tally.creatures]).toEqual([[OX, 1]]);
  });

  it("has only the kinds picked, and nothing to tell for the others' steps", () => {
    region.pick(new Set([YAGI]));
    region.first([rows("enemy_mob_monitor_state", [creature("a", OX, 0, 0), creature("b", YAGI, 1, 1)])], "moving");
    region.dirty.creatures = false;
    region.change([rows("mobile_entity_state", [moving("a", 2, 2)])]);
    expect(region.dirty.creatures).toBe(false);
    region.change([rows("mobile_entity_state", [moving("b", 2, 2)])]);
    expect(region.dirty.creatures).toBe(true);
    expect(seen(region.creatureMarks())).toEqual([[YAGI, 2, 2]]);
  });

  it("are the players signed in and outside, but for those watched", () => {
    const names = [["p", "Edda"], ["q", "Bram"], ["r", "Cade"]];
    region.first(
      [
        rows("signed_in_player_state", [["p"], ["q"], ["r"]]),
        rows("player_username_state", names),
        rows("mobile_entity_state", [moving("p", 1, 1), moving("q", 2, 2), moving("r", 3, 3), moving("x", 9, 9)]),
      ],
      "moving",
    );
    const marks = region.playerMarks(new Set(["r"]));
    expect(marks.names).toEqual(["Edda", "Bram"]);
    expect(seen(marks)).toEqual([[0, 1, 1], [0, 2, 2]]);
    region.change([rows("signed_in_player_state", [], [["q"]])]);
    region.change([rows("mobile_entity_state", [], [moving("p", 1, 1)])]);
    expect(region.playerMarks(none).ids).toEqual(["r"]);
  });
});

describe("what stands in a region", () => {
  const kind = (id: string, k: number) => [id, k, 0];

  it("shows once both its kind and its place have come", () => {
    region.first([rows("resource_state", [kind("a", 7), kind("b", 8)]), rows("location_state", [standing("a", 1, 2)])], "standing");
    expect(seen(region.resourceMarks().outside)).toEqual([[7, 1, 2]]);
    region.change([rows("location_state", [standing("b", 3, 4)])]);
    region.change([rows("resource_state", [], [kind("a", 7)]), rows("location_state", [], [standing("a", 1, 2)])]);
    expect(seen(region.resourceMarks().outside)).toEqual([[8, 3, 4]]);
    expect([...region.tally.resources]).toEqual([[8, 1]]);
  });

  it("stands at its cave's mouth when it is inside one, once that is known", () => {
    region.first([rows("resource_state", [kind("a", 7)]), rows("location_state", [standing("a", 1, 2, 55)])], "standing");
    expect(region.resourceMarks().caves.runs).toEqual([]);
    region.setMouths(new Map([[55, [100, 200]]]));
    expect(seen(region.resourceMarks().caves)).toEqual([[7, 100, 200]]);
    expect(region.resourceMarks().outside.runs).toEqual([]);
  });

  it("comes and goes a kind at a time", () => {
    const at = (id: string, k: number, e: number) => [rows("resource_state", [kind(id, k)]), rows("location_state", [standing(id, e, 0)])];
    region.putKinds([7, 8], [...at("a", 7, 1), ...at("b", 8, 2)]);
    region.putKinds([9], at("c", 9, 3));
    // Told anew after a break: what went meanwhile is gone.
    region.putKinds([7, 8], at("d", 7, 4));
    expect(seen(region.resourceMarks().outside)).toEqual([[9, 3, 0], [7, 4, 0]]);
    region.dropKinds([9]);
    expect(seen(region.resourceMarks().outside)).toEqual([[7, 4, 0]]);
    expect([...region.tally.resources]).toEqual([[7, 1]]);
  });

  it("leaves what moves alone when it is told anew", () => {
    region.first([rows("enemy_mob_monitor_state", [creature("a", OX, 0, 0)])], "moving");
    region.first([rows("resource_state", [kind("a1", 7)]), rows("location_state", [standing("a1", 1, 2)])], "standing");
    expect(region.creatureMarks().runs).toHaveLength(1);
    region.first([], "moving");
    expect(region.resourceMarks().outside.runs).toHaveLength(1);
  });
});

describe("a region's places", () => {
  const claim = (id: string, name: string, neutral: boolean, building = `${id}0`) => [id, "0", building, name, neutral];
  const local = (id: string, e: number, n: number, dimension = 1) => [id, 0, [0, [e * 3, n * 3, dimension]]];
  const at = (id: string, e: number, n: number) => [`${id}5`, id, [Math.round(e * 3 - (n * 3) / 2), n * 3, 1]];

  it("are told apart by their claims' names, and have the services of their claims", () => {
    const named: [string, boolean][] = [
      ["Test Harbor", false],
      ["Test Cave (N: 1, E: 2)", true],
      ["Watchtower (N: 1, E: 2)", true],
      ["Maker's Tree (N: 1, E: 2)", true],
      ["Hexite Vault (N: 1, E: 2)", true],
      ["Old Temple Entrance (N: 1, E: 2)", true],
      ["Deep Mine Entrance (N: 1, E: 2)", true],
      ["Testleaf", true],
      ["Lost Outpost", true],
      ["Berry Bush Event (N: 1, E: 2)", true],
    ];
    const { places } = readPlaces(14, SHAPES, [
      rows("claim_state", named.map(([name, neutral], i) => claim(`${i + 1}`, name, neutral))),
      rows("claim_local_state", [...named.map((_, i) => local(`${i + 1}`, i, 9)), local("99", 1, 1)]),
      rows("claim_tech_state", [["1", [1, 200, 300, 729161904, 400], 0], ["2", [1], 0]]),
      rows("dungeon_state", [["90", [0, 0, 1]]]),
      rows("marketplace_state", [at("1", 0, 9)]),
      rows("regional_bank_state", [at("1", 40, 60)]),
    ]);
    expect(places.places.map((p) => [p.name, p.kind])).toEqual([
      ["Test Harbor", "claim"],
      ["Test Cave", "cave"],
      ["Watchtower", "watchtower"],
      ["Maker's Tree", "tree"],
      ["Hexite Vault", "event"],
      ["Old Temple Entrance", "temple"],
      ["Deep Mine Entrance", "dungeon"],
      ["Testleaf", "ruins"],
      ["Lost Outpost", "dungeon"],
    ]);
    expect(places.places[0]).toMatchObject({ e: 0, n: 9, services: ["Regional Bank", "Market"], tier: 3 });
    // Of a player's claim alone.
    expect(places.places[1].tier).toBeUndefined();
    // A building's place is kept in axial coordinates.
    expect(places.banks).toEqual([{ name: "Test Harbor", e: 40, n: 60 }]);
  });

  it("are of the tier whose township they have, one short of the tier they may go on with", () => {
    const tiers = { new: [1, 200], second: [1, 200, 300], eighth: [1, 200, 300, 400, 500, 600, 700, 800, 1756599942, 900], tenth: [1, 200, 900, 1000, 442389180] };
    const ids = Object.keys(tiers).map((_, i) => `${i + 1}`);
    const { places } = readPlaces(14, SHAPES, [
      rows("claim_state", ids.map((id) => claim(id, `Test ${id}`, false))),
      rows("claim_local_state", ids.map((id) => local(id, 0, 9))),
      rows("claim_tech_state", Object.values(tiers).map((learned, i) => [ids[i], learned, 0])),
    ]);
    expect(places.places.map((p) => p.tier)).toEqual([1, 2, 8, 10]);
  });

  it("have their stones by kind, but one nobody has claimed, and each cave's way out", () => {
    const { places, mouths } = readPlaces(14, SHAPES, [
      rows("claim_state", [claim("1", "Test Harbor", false)]),
      rows("claim_local_state", [local("1", 0, 9)]),
      rows("waystone_state", [at("1", 10, 20), at("2", 1, 1)]),
      rows("building_state", [["15", "1", 0, 911652136]]),
      rows("portal_state", [["in", "0", 0, 0, 1], ["out", "0", 30, 60, 1]]),
      rows("location_state", [standing("in", 5, 5), standing("out", 1, 1, 77)]),
    ]);
    expect(places.stones).toEqual([{ name: "Test Harbor", claim: "1", town: false, kind: "Departure Waystone", receives: false, e: 10, n: 20 }]);
    expect([...mouths]).toEqual([[77, [10, 20]]]);
  });

  it("are left by the door that leads outside, not by one to another floor", () => {
    const door = (x: number, z: number, dimension: number) => ["1", "0", x, z, dimension];
    expect(wayOut(SHAPES, [rows("portal_state", [door(3, 3, 78), door(30, 60, 1)])])).toEqual([10, 20]);
    expect(wayOut(SHAPES, [rows("portal_state", [door(3, 3, 78)])])).toBeNull();
  });
});
