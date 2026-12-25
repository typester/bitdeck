// Subscriptions to one module for the map. As with relay/feed.ts a connection moves to the other relay when one fails and
// backs off while both do, but it hands every change on as it comes, and holds nothing itself.

import type { FeedInfo } from "#relay/feed.ts";
import { addMessage, dropMessage, parseMessage, subscribeMessage, type ServerMessage, type TableUpdate } from "#relay/protocol.ts";
import { PROTOCOL, RELAYS, subscribeUrl } from "#relay/relays.ts";

const [OPEN_MS, ANSWER_MS, SILENCE_MS, MOST_WAIT_MS] = [8_000, 30_000, 45_000, 60_000];
/** Between two new connections: relay.bitcraftsync.app refuses many at once. */
const APART_MS = 500;

interface Told {
  change?(tables: TableUpdate[]): void;
  info?(info: FeedInfo): void;
}

/** The relay a new connection begins with: for a while the one that answered when the first did not. */
let begin = { relay: 0, until: 0 };
const BEGIN_MS = 10 * 60_000;

let next = 0;
function turn(): number {
  const now = Date.now();
  const at = Math.max(next, now);
  next = at + APART_MS;
  return at - now;
}

type Answer = Extract<ServerMessage, { kind: "initial" | "applied" }>;

abstract class Connection {
  private ws: WebSocket | null = null;
  private relay = Date.now() < begin.until ? begin.relay : 0;
  private wait = 1000;
  private failures = 0;
  private everLive = false;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Gives up on the connection there is. */
  private lost = () => {};

  constructor(
    private readonly module: string,
    private readonly told: Told,
    /** Something moves there all the time, so that silence is a dead connection. */
    private readonly busy = false,
  ) {
    this.timer = setTimeout(() => this.connect(), turn());
  }

  /** Asks for all that is wanted, on a connection just opened. */
  protected abstract askAll(): void;
  /** Whether an answer was one still wanted, and whether more are to come. */
  protected abstract take(answer: Answer): { wanted: boolean; more: boolean };

  /** Begins again, as after the computer has slept. */
  again() {
    if (this.closed) return;
    this.drop();
    this.timer = setTimeout(() => this.connect(), turn());
  }

  close() {
    this.closed = true;
    this.drop();
  }

  private drop() {
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private tell(status: FeedInfo["status"]) {
    this.told.info?.({ status, relay: RELAYS[this.relay].name });
  }

  private connect() {
    this.tell(this.failures >= 2 ? "offline" : this.everLive ? "reconnecting" : "connecting");
    const ws = new WebSocket(`${subscribeUrl(RELAYS[this.relay], this.module)}&light=true`, PROTOCOL);
    this.ws = ws;
    let answered = false;
    this.lost = () => {
      if (ws !== this.ws) return;
      this.drop();
      if (answered) this.tell("reconnecting");
      else {
        this.failures += 1;
        this.relay = (this.relay + 1) % RELAYS.length;
      }
      this.timer = setTimeout(() => this.connect(), this.wait);
      if (!answered) this.wait = Math.min(this.wait * 2, MOST_WAIT_MS);
    };
    const { lost } = this;
    ws.onopen = () => ws === this.ws && this.askAll();
    ws.onclose = lost;
    ws.onmessage = ({ data }) => {
      if (ws !== this.ws) return;
      const message = parseMessage(String(data));
      if (message.kind === "error") return lost();
      if (message.kind === "initial" || message.kind === "applied") {
        const { wanted, more } = this.take(message);
        if (!wanted) return;
        if (!answered) {
          answered = this.everLive = true;
          this.failures = 0;
          this.wait = 1000;
          begin = { relay: this.relay, until: Date.now() + BEGIN_MS };
          this.tell("live");
        }
        if (!more) clearTimeout(this.timer);
      } else if (message.kind === "transaction" && answered) this.told.change?.(message.tables);
      if (answered && this.busy) this.within(SILENCE_MS);
    };
    this.within(OPEN_MS);
  }

  /** Something is to be heard in this time. */
  private within(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(this.lost, ms);
  }

  /** `more`: answers are to come, to this or to what was asked before. */
  protected send(message: string, more = true) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(message);
    if (more) this.within(ANSWER_MS);
    else clearTimeout(this.timer);
  }
}

export interface Heard extends Told {
  first(tables: TableUpdate[]): void;
}

/** "busy": something moves there all the time. "once": over after its first answer. */
export type Sort = "busy" | "quiet" | "once";

/** One question, and what changes of its answer. */
export class Socket extends Connection {
  /** The number of the last question, and of the last answered. */
  private asked = 0;
  private answered = 0;

  constructor(
    module: string,
    private queries: string[],
    private readonly heard: Heard,
    private readonly sort: Sort = "quiet",
  ) {
    super(module, heard, sort === "busy");
  }

  /** What was asked last has no answer yet. */
  get waiting(): boolean {
    return this.answered !== this.asked || !this.asked;
  }

  /** Asks for something else on the same connection: it takes the place of what was asked for. */
  ask(queries: string[]) {
    if (queries.join() === this.queries.join()) return;
    this.queries = queries;
    this.askAll();
  }

  protected askAll() {
    this.send(subscribeMessage(this.queries, ++this.asked));
  }

  protected take({ tables, request }: Answer) {
    // To what was asked before: the answer to the last is still to come.
    if (request !== undefined && request !== this.asked) return { wanted: false, more: true };
    this.answered = this.asked;
    if (this.sort === "once") this.close();
    this.heard.first(tables);
    return { wanted: true, more: false };
  }
}

/** A line with no question on it is closed after this long. */
const IDLE_MS = 20_000;

/** Several questions on one connection, each asked and let go of by itself. */
export class Several extends Connection {
  private readonly held = new Map<string, { id: number; queries: string[]; done?: (tables: TableUpdate[]) => void }>();
  /** The numbers of those not answered yet. */
  private readonly waiting = new Map<number, string>();
  private last = 0;
  private idling: ReturnType<typeof setTimeout> | undefined;

  constructor(
    module: string,
    private readonly heard: Told & { first(question: string, tables: TableUpdate[]): void; idle(): void },
  ) {
    super(module, heard);
  }

  /** These, by their names, and no others from now on, but for those asked once. */
  keep(questions: ReadonlyMap<string, string[]>) {
    for (const [name, { done }] of this.held) if (!done && !questions.has(name)) this.letGo(name);
    for (const [name, queries] of questions) if (!this.held.has(name)) this.hold(name, queries);
    this.rest();
  }

  /** The questions with no answer yet, by their names. */
  unanswered(): string[] {
    return [...this.waiting.values()];
  }

  /** The first answer alone. */
  once(queries: string[]): Promise<TableUpdate[]> {
    return new Promise((done) => this.hold(`once ${this.last + 1}`, queries, done));
  }

  private hold(name: string, queries: string[], done?: (tables: TableUpdate[]) => void) {
    this.held.set(name, { id: ++this.last, queries, done });
    this.add(name);
    this.rest();
  }

  private letGo(name: string) {
    const { id } = this.held.get(name)!;
    this.held.delete(name);
    this.waiting.delete(id);
    this.send(dropMessage(id), this.waiting.size > 0);
  }

  private rest() {
    clearTimeout(this.idling);
    if (this.held.size) return;
    this.idling = setTimeout(() => {
      this.close();
      this.heard.idle();
    }, IDLE_MS);
  }

  private add(name: string) {
    const { id, queries } = this.held.get(name)!;
    this.waiting.set(id, name);
    this.send(addMessage(id, queries));
  }

  protected askAll() {
    this.waiting.clear();
    for (const name of this.held.keys()) this.add(name);
  }

  protected take({ tables, question = -1 }: Answer) {
    const name = this.waiting.get(question);
    if (name === undefined) return { wanted: false, more: true };
    this.waiting.delete(question);
    const { done } = this.held.get(name)!;
    if (done) {
      this.letGo(name);
      done(tables);
      this.rest();
    } else this.heard.first(name, tables);
    return { wanted: true, more: this.waiting.size > 0 };
  }
}
