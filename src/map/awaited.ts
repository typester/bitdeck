// What the lists are to show as still coming. The worker says what its regions have not answered, but only a moment after it
// was asked, and a view on the move asks for nothing until it rests: until then the page knows it by itself.

import type { Ask, Waiting } from "./messages.ts";

const NOTHING: Waiting = { creatures: false, players: false, resources: [] };

export class Awaited {
  private open: Waiting = { creatures: true, players: true, resources: [] };
  /** Asked for and not taken in by the worker yet. */
  private expected = NOTHING;
  private asks = 0;
  private kinds: ReadonlySet<number> = new Set();
  /** The view has moved on: what its regions hold is asked for once it rests. */
  private moving = false;

  asked(ask: Ask) {
    this.asks += 1;
    if (ask.type === "regions") {
      this.moving = false;
      this.expected = { ...this.expected, creatures: true, players: ask.close };
    } else if (ask.type === "kinds") {
      const wanted = ask.resources.map((r) => r.id);
      const fresh = wanted.filter((id) => !this.kinds.has(id));
      this.expected = { ...this.expected, creatures: ask.creatures.length > 0, resources: [...this.expected.resources, ...fresh] };
      this.kinds = new Set(wanted);
    }
  }

  /** `heard`: how many asks the worker had taken in when it said so. */
  told({ creatures, players, resources }: Waiting, heard: number) {
    this.open = { creatures, players, resources };
    if (heard === this.asks) this.expected = NOTHING;
  }

  /** Whether that is news. */
  moved(on: boolean): boolean {
    const news = this.moving !== on;
    this.moving = on;
    return news;
  }

  now(): Waiting {
    const { open, expected, moving } = this;
    return {
      creatures: moving || open.creatures || expected.creatures,
      players: moving || open.players || expected.players,
      resources: [...new Set([...open.resources, ...expected.resources])],
    };
  }
}
