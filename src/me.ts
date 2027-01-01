// The visitor's character, by the name they gave: the same on every page but one that has its own, and kept in this browser
// alone.

import { Watched } from "#lib/watched.ts";
import { ownKey } from "#own.ts";

export interface Me {
  id: string;
  identity: string;
  name: string;
}

const KEY = ownKey("me:v1");

function read(): Me | null {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "null") as Me | null;
    return m && [m.id, m.identity, m.name].every((x) => typeof x === "string" && x) ? m : null;
  } catch {
    return null;
  }
}

export const me = new Watched<Me | null>(read());

export function setMe(m: Me | null) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    // Not kept: it lasts until the page closes.
  }
  me.set(m);
}
