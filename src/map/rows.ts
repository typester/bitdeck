// Reads the few columns the map needs of a row. relay.bitjita.com sends a row as its columns in order, relay.bitcraftsync.app
// a first answer's as an object by name.

import type { TableUpdate } from "#relay/protocol.ts";
import { decode, type Shape, type TableShape } from "#relay/schema.ts";

export type Shapes = Record<string, TableShape>;

const fieldsOf = (shape: Shape): [string, Shape][] => (typeof shape === "object" && "p" in shape ? shape.p : []);
const cell = (row: unknown, i: number, name: string) => (Array.isArray(row) ? row[i] : (row as Record<string, unknown>)[name]);

/** A row's named columns, in the order asked for. */
export function reader(shape: Shape, names: string[]): (row: unknown) => any[] {
  const fields = fieldsOf(shape);
  const columns = names.map((name) => {
    const i = fields.findIndex(([n]) => n === name);
    if (i < 0) throw new Error(`No column ${name}`);
    return [i, name, fields[i][1]] as const;
  });
  return (row) => columns.map(([i, name, s]) => decode(s, cell(row, i, name)));
}

/** An enum's place among its variants, which is its number in the game's tables. */
export function tagReader(shape: Shape, name: string): (row: unknown) => number {
  const fields = fieldsOf(shape);
  const i = fields.findIndex(([n]) => n === name);
  const s = fields[i]?.[1];
  const variants = typeof s === "object" && "s" in s ? s.s.map(([n]) => n.toLowerCase()) : [];
  return (row) => {
    const v = cell(row, i, name);
    if (typeof v === "number") return v;
    if (Array.isArray(v)) return Number(v[0]);
    return variants.indexOf(Object.keys(v as object)[0]?.toLowerCase() ?? "");
  };
}

export const insertsOf = (tables: TableUpdate[], table: string): unknown[] => tables.filter((t) => t.table === table).flatMap((t) => t.inserts);
export const deletesOf = (tables: TableUpdate[], table: string): unknown[] => tables.filter((t) => t.table === table).flatMap((t) => t.deletes);
