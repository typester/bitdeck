// Structured data in an address: msgpack in base64url without padding, about as short as an address can hold it.

import { decode, encode } from "@msgpack/msgpack";

export function toToken(data: unknown): string {
  let binary = "";
  for (const b of encode(data)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Null for what cannot be read. */
export function fromToken(text: string): unknown {
  if (!text || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    return decode(Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}
