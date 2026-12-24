import { describe, expect, it } from "vitest";
import { combinedInfo } from "#data/combined.ts";
import { boardKind, rank, unrankedOf, type PlayerChip } from "#race/ranking.ts";
import { TOTAL_LEVEL, TOTAL_XP } from "#race/address.ts";

describe("the ranking", () => {
  it("puts the most XP first, each with the XP to the one above", () => {
    const rows = rank([
      { key: "edda", name: "Edda", xp: 41_492_512, level: 84 },
      { key: "bram", name: "Bram", xp: 46_374_525, level: 85 },
      { key: "cade", name: "Cade", xp: 46_022_826, level: 85 },
    ]);
    expect(rows.map((r) => [r.name, r.behind])).toEqual([
      ["Bram", null],
      ["Cade", 351_699],
      ["Edda", 4_530_314],
    ]);
  });

  it("orders ties by name", () => {
    expect(rank([{ key: "b", name: "b", xp: 5, level: 1 }, { key: "a", name: "a", xp: 5, level: 1 }]).map((r) => r.name)).toEqual([
      "a",
      "b",
    ]);
  });

  it("ranks a Total level board by levels, then XP, each with the levels to the one above", () => {
    const rows = rank(
      [
        { key: "bram", name: "Bram", xp: 102_938_048, level: 450 },
        { key: "cade", name: "Cade", xp: 74_837_179, level: 531 },
        { key: "edda", name: "Edda", xp: 82_031_835, level: 746 },
        { key: "tie", name: "tie", xp: 90_000_000, level: 450 },
      ],
      "level",
    );
    expect(rows.map((r) => [r.name, r.behind])).toEqual([
      ["Edda", null],
      ["Cade", 215],
      ["Bram", 81],
      ["tie", 0],
    ]);
  });

  it("tells a board's kind from what was picked", () => {
    const skills = [{ id: 9, name: "Hunting" }, { id: 8, name: "Leatherworking" }];
    expect(boardKind(9, skills)).toEqual({ kind: "skill", skillId: 9, title: "Hunting" });
    expect(boardKind(TOTAL_XP, skills)).toEqual({ kind: "total-xp", skillId: null, title: "Total XP" });
    expect(boardKind(TOTAL_LEVEL, skills)).toEqual({ kind: "total-level", skillId: null, title: "Total level" });
    expect(boardKind(99, skills).kind).toBeNull();
    expect(boardKind(9, []).kind).toBeNull();
    expect(boardKind(null, skills).kind).toBeNull();
  });

  it("shows the worst of the feeds' states", () => {
    const live = { status: "live" as const, relay: "relay.bitcraftsync.app" };
    const down = { status: "reconnecting" as const, relay: "relay.bitjita.com" };
    expect(combinedInfo([live, down, live])).toEqual(down);
    expect(combinedInfo([live]).status).toBe("live");
    expect(combinedInfo([]).status).toBe("connecting");
  });
});

describe("the players a board can't rank", () => {
  const chips: PlayerChip[] = [
    { key: "bram", name: "Bram", lookup: "found" },
    { key: "zzqxwv", name: "zzqxwv", lookup: "missing" },
    { key: "dara", name: "Dara", lookup: "looking" },
    { key: "edda", name: "Edda", lookup: "found" },
    { key: "cade", name: "Cade", lookup: "failed" },
  ];

  it("lists those not among the rows, still to come first and names not found last", () => {
    expect(unrankedOf(chips, new Set(["bram"]), true)).toEqual([
      { key: "dara", name: "Dara", state: "waiting" },
      { key: "edda", name: "Edda", state: "waiting" },
      { key: "cade", name: "Cade", state: "waiting" },
      { key: "zzqxwv", name: "zzqxwv", state: "missing" },
    ]);
  });

  it("names every player on a board without a skill, so they stay in sight", () => {
    expect(unrankedOf(chips, new Set(), false).map((u) => [u.name, u.state])).toEqual([
      ["Bram", "unranked"],
      ["Dara", "unranked"],
      ["Edda", "unranked"],
      ["Cade", "unranked"],
      ["zzqxwv", "missing"],
    ]);
  });

  it("has nothing to add once every player is a row", () => {
    expect(unrankedOf(chips.slice(0, 1), new Set(["bram"]), true)).toEqual([]);
    expect(unrankedOf([], new Set(), true)).toEqual([]);
  });
});
