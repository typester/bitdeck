import { expect, it } from "vitest";
import { Awaited } from "#map/awaited.ts";
import type { Ask, Waiting } from "#map/messages.ts";

const kinds = (creatures: number[], ...resources: number[]): Ask => ({ type: "kinds", creatures, resources: resources.map((id) => ({ id, group: null })) });
const all = (over: Partial<Waiting> = {}): Waiting => ({ creatures: false, players: false, resources: [], ...over });

/** The worker has taken in one ask and waits for nothing. */
function begun() {
  const a = new Awaited();
  a.asked(kinds([]));
  a.told(all(), 1);
  return a;
}

it("waits for everything until the worker has said a word", () => {
  expect(new Awaited().now()).toEqual(all({ creatures: true, players: true }));
  expect(begun().now()).toEqual(all());
});

it("waits for a kind from its pick on, for one picked right after too, and for none picked before", () => {
  const a = begun();
  a.asked(kinds([], 7));
  a.asked(kinds([], 7, 8));
  expect(a.now().resources).toEqual([7, 8]);
  // Said before it had heard of the second.
  a.told(all({ resources: [7] }), 2);
  expect(a.now().resources).toEqual([7, 8]);
  a.told(all({ resources: [8] }), 3);
  expect(a.now().resources).toEqual([8]);
  a.told(all(), 3);
  a.asked(kinds([], 8, 7));
  expect(a.now().resources).toEqual([]);
});

it("waits for what moves while the view does, whatever the worker says of the regions before", () => {
  const a = begun();
  expect([a.moved(true), a.moved(true)]).toEqual([true, false]);
  a.told(all(), 1);
  expect(a.now()).toEqual(all({ creatures: true, players: true }));
  a.asked({ type: "regions", regions: [9], close: true });
  expect(a.now()).toEqual(all({ creatures: true, players: true }));
  a.told(all({ creatures: true }), 2);
  expect(a.now()).toEqual(all({ creatures: true }));
});
