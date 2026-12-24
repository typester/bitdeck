// The two community relays that serve the game's public tables. Both accept any origin, so the page reads them
// directly; relay.bitcraftsync.app is asked first and relay.bitjita.com when it fails.

export interface Relay {
  name: string;
  host: string;
  /** bitcraftsync listens on a port per database: idc-global on 3000, idc-<n> on 3000 + n. */
  portPerModule: boolean;
}

export const RELAYS: Relay[] = [
  { name: "relay.bitcraftsync.app", host: "relay.bitcraftsync.app", portPerModule: true },
  { name: "relay.bitjita.com", host: "relay.bitjita.com", portPerModule: false },
];

function regionNumber(module: string): number {
  const m = /^idc-(\d+)$/.exec(module);
  return m ? Number(m[1]) : 0;
}

function origin(relay: Relay, module: string, scheme: "wss" | "https"): string {
  return relay.portPerModule
    ? `${scheme}://${relay.host}:${3000 + regionNumber(module)}`
    : `${scheme}://${relay.host}`;
}

export function subscribeUrl(relay: Relay, module: string): string {
  return `${origin(relay, module, "wss")}/v1/database/${module}/subscribe?compression=None`;
}

export function schemaUrl(relay: Relay, module: string): string {
  return `${origin(relay, module, "https")}/v1/database/${module}/schema?version=9`;
}

export const PROTOCOL = "v1.json.spacetimedb";

const HEAD_START_MS = 4_000;

/** The first answer of either relay: the second is asked once the first has failed, or been silent for a while. */
export function fromEither<T>(ask: (relay: Relay) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const left = [...RELAYS];
    const errors: string[] = [];
    const next = () => {
      const relay = left.shift();
      if (!relay) return;
      const silent = setTimeout(next, HEAD_START_MS);
      ask(relay)
        .then(resolve, (e) => {
          errors.push(`${relay.name}: ${e instanceof Error ? e.message : e}`);
          if (errors.length === RELAYS.length) reject(new Error(errors.join("; ")));
          else next();
        })
        .finally(() => clearTimeout(silent));
    };
    next();
  });
}

// A string literal, or an integer of 16 digits or more standing as a value. Matching string literals first leaves the
// digits inside them alone: both relays send each row as a JSON string inside the message.
const LONG_INTEGER = /"(?:[^"\\]|\\.)*"|(?<=[[:,]\s*)-?\d{16,}(?=\s*[,\]}])/g;

/** JSON.parse that keeps integers of 16 digits or more as strings, so entity ids keep every digit. */
export function parseLossless(text: string): unknown {
  return JSON.parse(text.replace(LONG_INTEGER, (m) => (m.charCodeAt(0) === 34 ? m : `"${m}"`)));
}

/** The module of a claim's region: the region is the claim id's top byte. */
export function regionModuleOfEntity(entityId: string): string {
  return `idc-${Number(BigInt(entityId) >> 56n)}`;
}
