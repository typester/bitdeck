// The page's colours: the visitor's choice, or the system's until they make one. index.html applies them before the
// first paint; this keeps them in step afterwards.

import { useEffect, useSyncExternalStore } from "react";
import { updateSettings, useSettings } from "./settings.ts";

export type Theme = "light" | "dark";

const BAR: Record<Theme, string> = { light: "#faf6ef", dark: "#1b1922" };
const media = matchMedia("(prefers-color-scheme: dark)");

function systemTheme(): Theme {
  return media.matches ? "dark" : "light";
}

function useSystemTheme(): Theme {
  return useSyncExternalStore((l) => {
    media.addEventListener("change", l);
    return () => media.removeEventListener("change", l);
  }, systemTheme);
}

function apply(theme: Theme) {
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  // Every colour changes at once, none easing in behind the background.
  const still = document.createElement("style");
  still.textContent = "*, *::before, *::after { transition: none !important; }";
  document.head.appendChild(still);
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[theme]);
  void getComputedStyle(root).color;
  requestAnimationFrame(() => still.remove());
}

export function useTheme(): [Theme, () => void] {
  const chosen = useSettings().theme;
  const system = useSystemTheme();
  const theme = chosen ?? system;
  useEffect(() => apply(theme), [theme]);
  return [theme, () => updateSettings({ theme: theme === "dark" ? "light" : "dark" })];
}
