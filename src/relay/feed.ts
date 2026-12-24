// A live subscription to one module. It connects to relay.bitcraftsync.app first and to relay.bitjita.com when that
// fails, comes back after the relays' routine drops, and backs off (1 s doubling to a minute) while both fail.
// A refused subscription ("module is still loading its initial state", for minutes after a relay restarts) counts as
// a failed connection, as does an initial answer that never comes.

import { applyTransaction, parseMessage, subscribeMessage, tablesFromInitial, type Tables } from "./protocol.ts";
import { PROTOCOL, RELAYS, subscribeUrl } from "./relays.ts";
import { shapesFor, type Row, type TableShape } from "./schema.ts";

export type FeedStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface FeedInfo {
  status: FeedStatus;
  relay: string;
}

export interface FeedEvent {
  /** A first answer replaces every table; a transaction changes the tables named in `touched`. */
  initial: boolean;
  touched: Set<string>;
  tables: Tables;
  /** A transaction's inserted rows by table (empty for a first answer). */
  inserts: Map<string, Row[]>;
}

const INITIAL_TIMEOUT_MS = 30_000;
const MAX_BACKOFF_MS = 60_000;

export class Feed {
  info: FeedInfo = { status: "connecting", relay: RELAYS[0].name };
  tables: Tables = new Map();

  private ws: WebSocket | null = null;
  private relay = 0;
  private backoff = 1000;
  private failures = 0;
  private queries: string[] = [];
  private sent = "";
  private requestId = 0;
  private shapes: Record<string, TableShape> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private live = false;
  private everLive = false;
  private closed = false;

  constructor(
    readonly module: string,
    private readonly tableNames: string[],
    private readonly onEvent: (e: FeedEvent) => void,
    private readonly onInfo: (info: FeedInfo) => void,
  ) {}

  setQueries(queries: string[]) {
    this.queries = queries;
    if (this.closed || !queries.length) return;
    if (!this.ws && !this.retry) void this.connect();
    else this.subscribe();
  }

  close() {
    this.closed = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private clearTimers() {
    if (this.retry) clearTimeout(this.retry);
    if (this.watchdog) clearTimeout(this.watchdog);
    this.retry = null;
    this.watchdog = null;
  }

  private setStatus(status: FeedStatus) {
    this.info = { status, relay: RELAYS[this.relay].name };
    this.onInfo(this.info);
  }

  private async connect() {
    this.retry = null;
    if (this.closed) return;
    this.setStatus(this.failures >= 2 ? "offline" : this.everLive ? "reconnecting" : "connecting");
    try {
      this.shapes = await shapesFor(this.module, this.tableNames);
    } catch {
      this.fail();
      return;
    }
    if (this.closed) return;
    const ws = new WebSocket(subscribeUrl(RELAYS[this.relay], this.module), PROTOCOL);
    this.ws = ws;
    this.live = false;
    this.sent = "";
    ws.onopen = () => this.subscribe();
    ws.onmessage = (event) => this.message(ws, String(event.data));
    ws.onclose = () => {
      if (this.ws === ws) this.dropped();
    };
  }

  private subscribe() {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN || !this.queries.length) return;
    const key = JSON.stringify(this.queries);
    if (key === this.sent) return;
    this.sent = key;
    ws.send(subscribeMessage(this.queries, ++this.requestId));
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.abandon(), INITIAL_TIMEOUT_MS);
  }

  /** Gives up on the current socket and counts it as a failure. */
  private abandon() {
    const ws = this.ws;
    this.ws = null;
    this.live = false;
    ws?.close();
    this.fail();
  }

  private message(ws: WebSocket, text: string) {
    if (ws !== this.ws || !this.shapes) return;
    let msg;
    try {
      msg = parseMessage(text);
    } catch {
      return;
    }
    if (msg.kind === "initial") {
      if (this.watchdog) clearTimeout(this.watchdog);
      this.watchdog = null;
      try {
        this.tables = tablesFromInitial(msg.tables, this.shapes);
      } catch {
        // Rows that do not fit the held shapes: the game changed. Read the schema again and start over.
        void shapesFor(this.module, this.tableNames, true).catch(() => undefined);
        this.abandon();
        return;
      }
      this.live = true;
      this.everLive = true;
      this.failures = 0;
      this.backoff = 1000;
      this.setStatus("live");
      this.onEvent({ initial: true, touched: new Set(this.tables.keys()), tables: this.tables, inserts: new Map() });
    } else if (msg.kind === "transaction") {
      if (!this.live) return;
      const { touched, inserts } = applyTransaction(this.tables, msg.tables, this.shapes);
      if (touched.size) this.onEvent({ initial: false, touched, tables: this.tables, inserts });
    } else if (msg.kind === "error") {
      this.abandon();
    }
  }

  /** The socket closed. A live one comes back on the same relay; one that never answered counts as a failure. */
  private dropped() {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.ws = null;
    if (this.closed) return;
    if (this.live) {
      this.live = false;
      this.setStatus("reconnecting");
      this.retry = setTimeout(() => void this.connect(), 1000);
    } else {
      this.fail();
    }
  }

  private fail() {
    if (this.closed) return;
    this.failures += 1;
    this.relay = (this.relay + 1) % RELAYS.length;
    const wait = this.backoff;
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    this.setStatus(this.failures >= 2 ? "offline" : this.everLive ? "reconnecting" : "connecting");
    this.retry = setTimeout(() => void this.connect(), wait);
  }
}
