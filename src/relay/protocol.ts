// The relays' messages: a Subscribe with SQL queries gets an InitialSubscription with every matching row, then a
// TransactionUpdate whenever a matching row changes (an update is a delete and an insert of the same key).

import { parseLossless } from "./relays.ts";
import { decode, keyOf, type Row, type TableShape } from "./schema.ts";

export interface TableUpdate {
  table: string;
  inserts: unknown[];
  deletes: unknown[];
}

export type ServerMessage =
  /** `request`: the question it answers, by the number that one had. */
  | { kind: "initial"; tables: TableUpdate[]; request?: number; question?: undefined }
  /** The answer to a question added beside others. */
  | { kind: "applied"; tables: TableUpdate[]; question: number; request?: undefined }
  | { kind: "transaction"; tables: TableUpdate[] }
  | { kind: "error"; error: string }
  | { kind: "other" };

interface WireTable {
  table_name: string;
  updates: { inserts?: unknown[]; deletes?: unknown[] }[];
}

const rowOf = (r: unknown) => (typeof r === "string" ? parseLossless(r) : r);

function tablesOf(list: WireTable[] | undefined): TableUpdate[] {
  return (list ?? []).map((t) => ({
    table: t.table_name,
    inserts: t.updates.flatMap((u) => (u.inserts ?? []).map(rowOf)),
    deletes: t.updates.flatMap((u) => (u.deletes ?? []).map(rowOf)),
  }));
}

export function parseMessage(text: string): ServerMessage {
  const msg = parseLossless(text) as Record<string, any>;
  if (msg.InitialSubscription) return { kind: "initial", tables: tablesOf(msg.InitialSubscription.database_update?.tables), request: msg.InitialSubscription.request_id };
  if (msg.SubscribeMultiApplied) {
    const { query_id, update } = msg.SubscribeMultiApplied;
    return { kind: "applied", tables: tablesOf(update?.tables), question: Number(query_id?.id) };
  }
  if (msg.TransactionUpdate) {
    const committed = msg.TransactionUpdate.status?.Committed;
    return committed ? { kind: "transaction", tables: tablesOf(committed.tables) } : { kind: "other" };
  }
  if (msg.TransactionUpdateLight) return { kind: "transaction", tables: tablesOf(msg.TransactionUpdateLight.update?.tables) };
  if (msg.SubscriptionError) return { kind: "error", error: String(msg.SubscriptionError.error ?? "subscription refused") };
  return { kind: "other" };
}

export function subscribeMessage(queries: string[], requestId: number): string {
  return JSON.stringify({ Subscribe: { query_strings: queries, request_id: requestId } });
}

/** Adds a question beside those asked already, by a number of its own. */
export function addMessage(question: number, queries: string[]): string {
  return JSON.stringify({ SubscribeMulti: { query_strings: queries, request_id: question, query_id: { id: question } } });
}

export function dropMessage(question: number): string {
  return JSON.stringify({ UnsubscribeMulti: { request_id: question, query_id: { id: question } } });
}

/** Rows of a table by primary key. */
export type TableRows = Map<string, Row>;
export type Tables = Map<string, TableRows>;

export function decodeRows(shape: TableShape, rows: unknown[]): Row[] {
  return rows.map((r) => decode(shape.shape, r) as Row);
}

/** Every table of an initial answer, keyed by primary key. Tables without a known shape are skipped. */
export function tablesFromInitial(updates: TableUpdate[], shapes: Record<string, TableShape>): Tables {
  const out: Tables = new Map();
  for (const u of updates) {
    const shape = shapes[u.table];
    if (!shape) continue;
    const rows = out.get(u.table) ?? new Map();
    for (const row of decodeRows(shape, u.inserts)) rows.set(keyOf(shape, row), row);
    out.set(u.table, rows);
  }
  return out;
}

export interface Applied {
  touched: Set<string>;
  /** The rows the transaction inserted, by table. One transaction is one reducer call: a swing's rows come together. */
  inserts: Map<string, Row[]>;
}

/** Applies a transaction to the held tables; returns the tables it touched and the rows it inserted. */
export function applyTransaction(tables: Tables, updates: TableUpdate[], shapes: Record<string, TableShape>): Applied {
  const touched = new Set<string>();
  const inserts = new Map<string, Row[]>();
  for (const u of updates) {
    const shape = shapes[u.table];
    if (!shape) continue;
    const rows = tables.get(u.table) ?? new Map();
    for (const row of decodeRows(shape, u.deletes)) rows.delete(keyOf(shape, row));
    const inserted = decodeRows(shape, u.inserts);
    for (const row of inserted) rows.set(keyOf(shape, row), row);
    if (inserted.length) inserts.set(u.table, [...(inserts.get(u.table) ?? []), ...inserted]);
    tables.set(u.table, rows);
    touched.add(u.table);
  }
  return { touched, inserts };
}
