// How a character watched is: where on the map, and in words.

import { whereTo } from "./hex.ts";
import type { Whereabouts } from "./messages.ts";
import { placeAt } from "./paths.ts";
import type { Seen } from "./settings.ts";

export interface Status {
  /** Where they are, went inside, or were last seen; null when not known. */
  at: [number, number] | null;
  inside: boolean;
  away: boolean;
  text: string;
}

export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} d ago`;
}

/** The character whose map it is: where they are, went inside or were last seen, and their region. */
export interface Mine {
  at: [number, number] | null;
  region: number | null;
  /** Signed out, and nobody has kept where. */
  lost?: boolean;
}

type From = Mine & { regionName(region: number): string };

/** Where someone signed out is to be looked for: where they were last seen here, or else where they signed out, as the relays keep it. */
export const awayAt = (w: Whereabouts | undefined, last: Seen | null): [number, number] | null => (last ? [last.e, last.n] : w?.path ? [w.path[2], w.path[3]] : null);

/** `now` in the marks' seconds, `date` as the calendar has it. A row kept after a sign-out is no sighting. */
export function statusOf(w: Whereabouts | undefined, last: Seen | null, from: From, now: number, date: number): Status {
  if (w?.online === false) return { at: awayAt(w, last), inside: false, away: true, text: last ? `Offline · ${ago(date - last.at)}` : "Offline" };
  if (!w) return { at: null, inside: false, away: false, text: "" };
  const at = w.path ? placeAt(w.path, 0, now) : w.inside && last ? ([last.e, last.n] as [number, number]) : null;
  const elsewhere = w.region !== null && w.region !== from.region ? from.regionName(w.region) : null;
  const where = w.inside ? "Inside" : at && from.at ? whereTo(...from.at, ...at) : null;
  return { at, inside: w.inside, away: false, text: [w.online ? "Online" : null, elsewhere, where].filter(Boolean).join(" · ") };
}
