// What a page keeps for itself alone. A site may have the map on several pages: one that names itself, by data-own on its
// <html>, has a character, a view and a voyage of its own, and all else in common with the others.

/** What the page calls itself, if it does. */
export const own = globalThis.document?.documentElement?.dataset.own;

/** The key this page keeps something of its own by. */
export const ownKey = (key: string): string => (own ? `${own}:${key}` : key);

type Some = Record<string, unknown>;

function load(key: string): Some {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return value && typeof value === "object" ? (value as Some) : {};
  } catch {
    return {};
  }
}

/** Settings kept together by one key, but for those that are the page's own. */
export class Kept<T extends object> {
  /** By which they are, for who listens for another window's. */
  readonly keys: readonly string[];

  constructor(
    private readonly key: string,
    private readonly apart: readonly (keyof T)[],
  ) {
    this.keys = [...new Set([key, ownKey(key)])];
  }

  read(): Partial<T> {
    return Object.assign({}, ...this.keys.map((key) => this.part(key, load(key)))) as Partial<T>;
  }

  /** Only what is given goes over what is kept: what another window chose since stays. */
  write(over: Partial<T>) {
    for (const key of this.keys) {
      const part = this.part(key, over);
      if (!Object.keys(part).length) continue;
      try {
        localStorage.setItem(key, JSON.stringify({ ...load(key), ...part }));
      } catch {
        // Not kept: it lasts until the page closes.
      }
    }
  }

  private part(key: string, all: object): Some {
    return Object.fromEntries(Object.entries(all).filter(([name]) => (this.apart.includes(name as keyof T) ? ownKey(this.key) : this.key) === key));
  }
}
