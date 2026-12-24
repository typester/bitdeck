// The pages in one, each at a path of its own, which keep running behind the one shown.

import { Watched } from "#lib/watched.ts";

export type Page = "map" | "race" | "about";

const PATHS: Record<Page, string> = { map: "/", race: "/race", about: "/about" };
/** What a page keeps in its address, put back on coming back to it. */
const searches: Partial<Record<Page, string>> = {};

const pageAt = (path: string): Page => (Object.keys(PATHS) as Page[]).find((p) => PATHS[p] === path.replace(/(.)\/$/, "$1").replace(/\.html$/, "")) ?? "map";

export const page = new Watched<Page>(pageAt(location.pathname));
export const hrefOf = (to: Page): string => PATHS[to] + (searches[to] ?? "");

export function go(to: Page) {
  if (to === page.get()) return;
  history.pushState(null, "", hrefOf(to));
  page.set(to);
}

/** Keeps a page's choices in its address, now or once it is shown. */
export function remember(of: Page, search: string) {
  searches[of] = search;
  if (page.get() === of && location.search !== search) history.replaceState(null, "", hrefOf(of) + location.hash);
}

addEventListener("popstate", () => page.set(pageAt(location.pathname)));
