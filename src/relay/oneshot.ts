// One read: subscribe, take the first answer, close. Used for the game's static rows and for looking a name up.

import { decodeRows, parseMessage, subscribeMessage } from "./protocol.ts";
import { fromEither, PROTOCOL, subscribeUrl, type Relay } from "./relays.ts";
import { shapesFor, type Row, type TableShape } from "./schema.ts";

const BATCH = 250;

function once(relay: Relay, module: string, queries: string[], shapes: Record<string, TableShape>, timeoutMs: number) {
  return new Promise<Map<string, Row[]>>((resolve, reject) => {
    const ws = new WebSocket(subscribeUrl(relay, module), PROTOCOL);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`no answer in ${timeoutMs / 1000} s`));
    }, timeoutMs);
    ws.onopen = () => ws.send(subscribeMessage(queries, 1));
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("connection failed"));
    };
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = parseMessage(String(event.data));
      } catch {
        return;
      }
      if (msg.kind === "error") {
        clearTimeout(timer);
        ws.close();
        reject(new Error(msg.error));
      } else if (msg.kind === "initial") {
        clearTimeout(timer);
        ws.close();
        const out = new Map<string, Row[]>();
        for (const t of msg.tables) {
          const shape = shapes[t.table];
          if (shape) out.set(t.table, [...(out.get(t.table) ?? []), ...decodeRows(shape, t.inserts)]);
        }
        resolve(out);
      }
    };
  });
}

/** Rows of every table the queries touch, by table. Large sets go in batches of 250 queries. */
export async function query(module: string, tableNames: string[], queries: string[], timeoutMs = 30_000) {
  const shapes = await shapesFor(module, tableNames);
  const out = new Map<string, Row[]>();
  for (let i = 0; i < queries.length; i += BATCH) {
    const batch = queries.slice(i, i + BATCH);
    const rows = await fromEither((relay) => once(relay, module, batch, shapes, timeoutMs));
    for (const [table, list] of rows) out.set(table, [...(out.get(table) ?? []), ...list]);
  }
  return out;
}
