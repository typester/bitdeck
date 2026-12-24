// What the visitor chose, kept in this browser only: the colours, and how the race's boards lie.

import { useSyncExternalStore } from "react";
import type { Theme } from "./theme.ts";

/** Several boards side by side, or each across the page's width, one under another. */
export type Layout = "side" | "wide";

export interface Settings {
  // null follows the system's colours.
  theme: Theme | null;
  layout: Layout;
  /** The last boards, as the race's address has them (race/address.ts). */
  selection?: string;
}

// index.html reads `theme` from this key too, before the first paint.
const KEY = "settings:v1";

/** What was saved, with anything unknown or missing at its default. */
export function readSettings(saved: unknown): Settings {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  return {
    theme: s.theme === "light" || s.theme === "dark" ? s.theme : null,
    layout: s.layout === "wide" ? "wide" : "side",
    selection: typeof s.selection === "string" ? s.selection : undefined,
  };
}

function load(): Settings {
  try {
    return readSettings(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return readSettings(null);
  }
}

let current = load();
const listeners = new Set<() => void>();

export const getSettings = (): Settings => current;

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Not kept: the choice lasts until the page closes.
  }
  listeners.forEach((l) => l());
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
