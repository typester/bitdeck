import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { TITLES } from "./src/titles.ts";

const SITE = "https://bitdeck.typester.dev";
const version = new Date().toISOString();

/** A page's title and what a link to it shows, in the one HTML there is. */
function named(html: string, name: keyof typeof TITLES, path: string): string {
  const { title, description } = TITLES[name];
  const meta = (key: string, of: string, content: string) => `<meta ${key}="${of}" content="${content}" />`;
  const head = [
    `<title>${title}</title>`,
    meta("name", "description", description),
    `<link rel="canonical" href="${SITE}${path}" />`,
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:type", "website"),
    meta("property", "og:url", SITE + path),
    meta("property", "og:image", `${SITE}/card.jpg`),
    meta("name", "twitter:card", "summary_large_image"),
  ];
  return html.replace(/<!-- The title[^]*?<title>BitDeck<\/title>/, head.join("\n    "));
}

/**
 * The pages' HTML, one by one, and two files beside them. /version.json names the build, so that an open page can tell
 * when a newer one is up (src/version.ts). _headers lets browsers keep the hashed files for good, each by its name: a
 * rule for /assets/* is put on a 404 too, and a browser that asked for a new build's file a moment early would keep that
 * for a year. The map's ground is named by what is in it too, and there is no build without it.
 */
function files(): Plugin {
  return {
    name: "files",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const index = bundle["index.html"];
      if (index?.type !== "asset") throw new Error("no index.html");
      const html = String(index.source);
      index.source = named(html, "map", "/");
      for (const name of ["race", "about"] as const) this.emitFile({ type: "asset", fileName: `${name}.html`, source: named(html, name, `/${name}`) });
      const hashed = [...Object.keys(bundle).filter((f) => f.startsWith("assets/")), ...groundFiles()];
      const headers = hashed.map((f) => `/${f}\n  Cache-Control: public, max-age=31536000, immutable\n`);
      this.emitFile({ type: "asset", fileName: "_headers", source: headers.join("") });
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version }) });
    },
  };
}

/** What is read from the relays beforehand: the ground by its own list, the places and the sea. */
function groundFiles(): string[] {
  const dir = new URL("./public/", import.meta.url);
  const list = new URL("map/world.json", dir);
  if (!existsSync(list)) throw new Error("The map has no ground: npm run files");
  const { regions, places, sea } = JSON.parse(readFileSync(list, "utf8")) as { regions: { terrain: string; paving: string }[]; places: string; sea: { file: string } };
  const all = [...regions.flatMap((r) => [r.terrain, r.paving]), places, sea.file];
  const there = new Set(readdirSync(new URL("map/", dir)));
  const missing = all.filter((f) => !there.has(f));
  if (missing.length) throw new Error(`The map's ground lacks ${missing.join(", ")}: npm run files`);
  return all.map((f) => `map/${f}`);
}

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) },
  server: { port: 5183 },
  build: { target: "es2022" },
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), files()],
});
