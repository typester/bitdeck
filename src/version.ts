// Moves an open page to a newer build. Every build carries its own name and publishes the same in /version.json; once a
// minute, and when the page comes into view, that file is read, and the page reloads for a name that is not its own.
// Anything else in its place (offline, or a redirect to somewhere) leaves the page as it is. The new page and its files
// are fetched into the browser's cache before the reload, so that it cannot end in a page whose script is not up yet, as
// while a build is still being spread. Nor does it reload while that would lose something.

const CHECK_MS = 60_000;
/** A build still being spread may come back old: the same one is not tried again before this. */
const AGAIN_MS = 3 * 60_000;
const KEY = "reloaded:v1";

/** The version a /version.json names, or null for anything that is not one. */
export function versionIn(text: string): string | null {
  try {
    const { version } = JSON.parse(text) as { version?: unknown };
    return typeof version === "string" && version ? version : null;
  } catch {
    return null;
  }
}

/** The script and the styles a page's HTML loads. */
export function filesIn(html: string): string[] {
  return [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
}

/** Whether to reload for a version, given the last reload's (version and time). */
export function shouldReload(own: string, theirs: string | null, last: { version: string; at: number } | null, now: number): boolean {
  if (!theirs || theirs === own) return false;
  return !last || last.version !== theirs || now - last.at > AGAIN_MS;
}

async function got(url: string, cache?: RequestCache): Promise<string | null> {
  const response = await fetch(url, { cache, redirect: "manual" });
  const text = await response.text();
  return response.ok ? text : null;
}

async function check(own: string, busy: () => boolean) {
  if (document.visibilityState !== "visible" || busy()) return;
  try {
    const theirs = versionIn((await got("/version.json", "no-store")) ?? "");
    if (!shouldReload(own, theirs, JSON.parse(sessionStorage.getItem(KEY) ?? "null"), Date.now())) return;
    const page = await got("/", "reload");
    if (page === null) return;
    const files = await Promise.all(filesIn(page).map((f) => got(f)));
    if (!files.length || files.includes(null) || busy()) return;
    sessionStorage.setItem(KEY, JSON.stringify({ version: theirs, at: Date.now() }));
  } catch {
    // Offline, or nowhere to note the reload, which could then repeat every minute.
    return;
  }
  location.reload();
}

export function watchVersion(own: string, busy: () => boolean) {
  setInterval(() => void check(own, busy), CHECK_MS);
  document.addEventListener("visibilitychange", () => void check(own, busy));
}
