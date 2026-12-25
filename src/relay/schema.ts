// The tables' column layouts, from the relays' schema endpoint, and the decoding of rows with them.
//
// Both relays speak SpacetimeDB's JSON protocol. relay.bitjita.com sends a row as an array of its columns in
// declaration order; relay.bitcraftsync.app sends an initial row as an object by column name (in the same order) and
// a later one as an array. Nested products follow the same two forms. A row is decoded by its table's shape: products
// become objects by name, Option becomes the value or null, a plain enum its variant name, 64-bit and wider integers
// strings (entity ids pass 2^53).

import { fromEither, schemaUrl } from "./relays.ts";

export type Shape =
  | "big"
  | "num"
  | "str"
  | "bool"
  | "any"
  | { x: true }
  | { p: [string, Shape][] }
  | { s: [string, Shape][] }
  | { a: Shape };

export interface TableShape {
  pk: string[];
  shape: Shape;
}

export type Row = Record<string, unknown>;

interface AlgebraicType {
  Ref?: number;
  Product?: { elements: { name: { some?: string }; algebraic_type: AlgebraicType }[] };
  Sum?: { variants: { name: { some?: string }; algebraic_type: AlgebraicType }[] };
  Array?: AlgebraicType;
  [primitive: string]: unknown;
}

interface SchemaJson {
  typespace: { types: AlgebraicType[] };
  tables: { name: string; product_type_ref: number; primary_key: number[] }[];
}

// One-field products the protocol uses as wrappers: the value inside is what counts.
const WRAPPERS = new Set([
  "__timestamp_micros_since_unix_epoch__",
  "__time_duration_micros__",
  "__identity__",
  "__connection_id__",
]);
const BIG = new Set(["U64", "I64", "U128", "I128", "U256", "I256"]);
const NUM = new Set(["U8", "I8", "U16", "I16", "U32", "I32", "F32", "F64"]);

export function shapeOf(types: AlgebraicType[], type: AlgebraicType, depth = 0): Shape {
  if (depth > 32) return "any";
  let t = type;
  while (t.Ref !== undefined) t = types[t.Ref];
  if (t.Product) {
    const els = t.Product.elements;
    if (els.length === 1 && WRAPPERS.has(els[0].name.some ?? "")) return { x: true };
    return { p: els.map((e, i) => [e.name.some ?? String(i), shapeOf(types, e.algebraic_type, depth + 1)]) };
  }
  if (t.Sum) return { s: t.Sum.variants.map((v, i) => [v.name.some ?? String(i), shapeOf(types, v.algebraic_type, depth + 1)]) };
  if (t.Array) return { a: shapeOf(types, t.Array, depth + 1) };
  const kind = Object.keys(t)[0];
  if (BIG.has(kind)) return "big";
  if (NUM.has(kind)) return "num";
  if (kind === "String") return "str";
  if (kind === "Bool") return "bool";
  return "any";
}

/** The shapes of the named tables in a module's schema. Tables the schema lacks are left out. */
export function tableShapes(schema: SchemaJson, names: string[]): Record<string, TableShape> {
  const out: Record<string, TableShape> = {};
  for (const t of schema.tables) {
    if (!names.includes(t.name)) continue;
    const shape = shapeOf(schema.typespace.types, { Ref: t.product_type_ref });
    const cols = "p" in (shape as object) ? (shape as { p: [string, Shape][] }).p.map(([n]) => n) : [];
    out[t.name] = { pk: t.primary_key.map((i) => cols[i]), shape };
  }
  return out;
}

const valuesOf = (v: unknown): unknown[] =>
  Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v as Record<string, unknown>) : [];

export function decode(shape: Shape, v: unknown): unknown {
  if (shape === "big") return v === null || v === undefined ? v : String(v);
  if (shape === "num") return typeof v === "string" ? Number(v) : v;
  if (typeof shape === "string") return v;
  if ("x" in shape) return valuesOf(v)[0] ?? v;
  if ("p" in shape) {
    const vals = valuesOf(v);
    const out: Row = {};
    shape.p.forEach(([name, s], i) => {
      out[name] = decode(s, vals[i]);
    });
    return out;
  }
  if ("a" in shape) return valuesOf(v).map((x) => decode(shape.a, x));
  // A sum: [tag, payload]; an object { variant: payload } is taken too.
  let tag: number;
  let payload: unknown;
  if (Array.isArray(v)) {
    tag = Number(v[0]);
    payload = v[1];
  } else if (v && typeof v === "object") {
    const [key, value] = Object.entries(v as Record<string, unknown>)[0] ?? ["", undefined];
    tag = shape.s.findIndex(([name]) => name.toLowerCase() === key.toLowerCase());
    payload = value;
  } else {
    return v;
  }
  const variant = shape.s[tag];
  if (!variant) return null;
  const names = shape.s.map(([n]) => n.toLowerCase());
  if (names.length === 2 && names[0] === "some" && names[1] === "none") {
    return tag === 0 ? decode(variant[1], payload) : null;
  }
  const inner = variant[1];
  if (typeof inner === "object" && "p" in inner && inner.p.length === 0) return variant[0];
  return { [variant[0]]: decode(inner, payload) };
}

/** A key for a row by its primary key columns. */
export function keyOf(table: TableShape, row: Row): string {
  return table.pk.length ? table.pk.map((c) => String(row[c])).join("|") : JSON.stringify(row);
}

const CACHE_PREFIX = "schema:v1:";
const CACHE_DAYS = 7;
const memory = new Map<string, Promise<Record<string, TableShape>>>();

/** A question with no end would keep every later one waiting for it. */
const FETCH_MS = 30_000;

const fetchSchema = (module: string): Promise<SchemaJson> =>
  fromEither(async (relay) => {
    const response = await fetch(schemaUrl(relay, module), { signal: AbortSignal.timeout(FETCH_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as SchemaJson;
  });

/**
 * The shapes of the tables a page reads in a module. Kept in localStorage for a week, so the schema (some 800 KB a
 * region) is fetched rarely; `fresh` fetches it again (a row that does not fit means the game changed).
 */
export function shapesFor(module: string, names: string[], fresh = false): Promise<Record<string, TableShape>> {
  const key = `${module}:${[...names].sort().join(",")}`;
  if (!fresh) {
    const held = memory.get(key);
    if (held) return held;
    try {
      const saved = JSON.parse(localStorage.getItem(CACHE_PREFIX + key) ?? "null");
      if (saved && Date.now() - saved.at < CACHE_DAYS * 86_400_000 && names.every((n) => saved.tables[n])) {
        const p = Promise.resolve(saved.tables as Record<string, TableShape>);
        memory.set(key, p);
        return p;
      }
    } catch {
      // A broken entry is fetched again.
    }
  }
  const p = fetchSchema(module).then((schema) => {
    const tables = tableShapes(schema, names);
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), tables }));
    } catch {
      // Storage full or blocked: the page works without the copy.
    }
    return tables;
  });
  p.catch(() => memory.delete(key));
  memory.set(key, p);
  return p;
}
