// What the map shows, chosen in this browser, and where it was last looking.

import { Watched } from "#lib/watched.ts";
import type { Camera } from "./camera.ts";
import type { PlaceKind } from "./messages.ts";

export interface Picked {
  /** A kind's or a group's (kinds.ts). */
  key: string;
  colour: string;
  shown: boolean;
}

export interface Tracked {
  id: string;
  identity: string;
  name: string;
  colour: string;
  shown: boolean;
}

/** Where someone was, and when. */
export interface Seen {
  e: number;
  n: number;
  at: number;
}

export interface MapSettings {
  /** The character the map goes along with, by entity id. */
  follow: string | null;
  /** The first over the rest where they overlap. */
  picks: Picked[];
  tracked: Tracked[];
  /** Where each character watched was last, by entity id: the relays have no place for one signed out. */
  seen: Record<string, Seen>;
  others: { shown: boolean; colour: string };
  me: string;
  places: PlaceKind[];
  stones: boolean;
  banks: boolean;
  /** The places kept. */
  saved: boolean;
  paving: boolean;
  grid: boolean;
  /** Arrows over the sea, the way the wind blows. */
  wind: boolean;
  /** Of the marks. */
  size: number;
  /** How the resources to pick are laid out. */
  resourcesBy: "tiers" | "items";
}

export const SWATCHES = [
  "#b71c1c", "#e53935", "#ff453a", "#ff6e40", "#ff9f0a", "#ffb300", "#ffd60a", "#fff176",
  "#9cff2e", "#43a047", "#00c853", "#1de9b6", "#33e1ff", "#29b6f6", "#2979ff", "#283593",
  "#5e5ce6", "#8e8cff", "#7c4dff", "#bf5af2", "#e040fb", "#ff37a6", "#ff4081", "#f48fb1",
  "#fff9c4", "#c8e6c9", "#b3e5fc", "#e1bee7", "#ffffff", "#bdbdbd", "#616161", "#000000",
];
const FIRST = ["#ff453a", "#ffd60a", "#ff37a6", "#33e1ff", "#ff9f0a", "#bf5af2", "#9cff2e", "#8e8cff"];

export const START: MapSettings = {
  follow: null,
  picks: [],
  tracked: [],
  seen: {},
  others: { shown: true, colour: "#f5f5f5" },
  me: "#5865e0",
  places: ["claim", "dungeon", "temple", "ruins", "event", "tree"],
  stones: true,
  banks: true,
  saved: true,
  paving: true,
  grid: true,
  wind: false,
  size: 1.25,
  resourcesBy: "tiers",
};

const [KEY, CAMERA_KEY] = ["map:v1", "map:camera:v1"];

function saved<T>(key: string): Partial<T> | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return value && typeof value === "object" ? (value as Partial<T>) : null;
  } catch {
    return null;
  }
}

function keep(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not kept: it lasts until the page closes.
  }
}

const read = (): MapSettings => ({ ...START, ...saved<MapSettings>(KEY) });
export const settings = new Watched<MapSettings>(read());

// Two windows show the same.
if (typeof window !== "undefined") window.addEventListener("storage", (e) => e.key === KEY && settings.set(read()));

/** Only what was ever changed is kept, so that the rest is as it is for everybody new. */
export function change(over: Partial<MapSettings>) {
  settings.set({ ...settings.get(), ...over });
  keep(KEY, { ...saved<MapSettings>(KEY), ...over });
}

export const lastCamera = (): Camera | null => {
  const c = saved<Camera>(CAMERA_KEY);
  return c && [c.e, c.n, c.scale].every(Number.isFinite) ? (c as Camera) : null;
};
export const keepCamera = (camera: Camera) => keep(CAMERA_KEY, camera);

const nextColour = (): string => {
  const { picks, tracked } = settings.get();
  const used = [...picks, ...tracked].map((p) => p.colour);
  return FIRST.find((c) => !used.includes(c)) ?? FIRST[used.length % FIRST.length];
};

/** On the list: shown or hidden, its colour kept. Else put on it. */
export function toggle(key: string) {
  const { picks } = settings.get();
  if (picks.some((p) => p.key === key)) change({ picks: picks.map((p) => (p.key === key ? { ...p, shown: !p.shown } : p)) });
  else change({ picks: [...picks, { key, colour: nextColour(), shown: true }] });
}

export const drop = (key: string) => change({ picks: settings.get().picks.filter((p) => p.key !== key) });
export const recolour = (key: string, colour: string) => change({ picks: settings.get().picks.map((p) => (p.key === key ? { ...p, colour } : p)) });

/** One pick in front of another, or last. */
export function move(key: string, before: string | null) {
  const { picks } = settings.get();
  const held = picks.find((p) => p.key === key);
  if (!held || key === before) return;
  const rest = picks.filter((p) => p !== held);
  const at = before === null ? rest.length : rest.findIndex((p) => p.key === before);
  if (at >= 0) change({ picks: [...rest.slice(0, at), held, ...rest.slice(at)] });
}

export function track(person: Pick<Tracked, "id" | "identity" | "name">) {
  const { tracked } = settings.get();
  if (tracked.some((t) => t.id === person.id)) return retrack(person.id, { shown: true });
  change({ tracked: [...tracked, { ...person, colour: nextColour(), shown: true }] });
}

export function untrack(id: string) {
  const { tracked, follow, seen: { [id]: _, ...seen } } = settings.get();
  change({ tracked: tracked.filter((t) => t.id !== id), follow: follow === id ? null : follow, seen });
}

export const retrack = (id: string, over: Partial<Tracked>) =>
  change({ tracked: settings.get().tracked.map((t) => (t.id === id ? { ...t, ...over } : t)) });
