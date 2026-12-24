// The planner off the page's own thread.

import { unpacked, WORLD } from "#map/files.ts";
import type { WorldFile } from "#map/ground.ts";
import type { PlannerAsk, PlannerTold, Way } from "./messages.ts";
import { Planner, type Engine } from "./planner.ts";
import url from "./sail.wasm?url";

async function load(): Promise<Planner> {
  const { sea } = (await fetch(WORLD).then((r) => r.json())) as WorldFile;
  // The worker's own address is no base for one: it is built into the page's script.
  const wasm = fetch(new URL(url, self.location.origin));
  const [{ instance }, cells] = await Promise.all([WebAssembly.instantiateStreaming(wasm, {}), unpacked(sea.file)]);
  return new Planner(instance.exports as unknown as Engine, cells, sea);
}

let loaded: Promise<Planner> | null = null;
/** The voyage the planner is on. */
let id = 0;

async function answer(ask: PlannerAsk) {
  loaded ??= load();
  const planner = await loaded.catch((e: unknown) => {
    loaded = null;
    throw e;
  });
  const tell = (told: PlannerTold) => postMessage(told);
  const way = (w: Way | null) => tell({ type: "way", id: ask.id, way: w });
  if (ask.type === "winds") tell({ type: "winds", id: ask.id, degrees: planner.winds(ask.from, ask.step, ask.across, ask.up) });
  else if (ask.type === "sail") {
    id = ask.id;
    for (const w of planner.sail(ask.from, ask.to, ask.boat)) way(w);
  } else if (ask.id === id) way(planner.at(ask.at));
}

// One after another: an answer to where the boat is never comes before the way it is on.
let queue = Promise.resolve();
onmessage = ({ data }: MessageEvent<PlannerAsk>) => {
  queue = queue.then(() => answer(data)).catch((e: unknown) => console.error(e));
};
