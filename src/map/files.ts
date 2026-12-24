// The files read from the relays beforehand (scripts/world.ts), packed, for the page and its workers.

const FILES = `${globalThis.location?.origin}/map/`;
export const WORLD = `${FILES}world.json`;

export async function unpacked(file: string): Promise<ArrayBuffer> {
  const response = await fetch(FILES + file);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
