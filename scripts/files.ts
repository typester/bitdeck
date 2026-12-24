// The map's ground as last published: the release of this repository that ground.json names, into public/map/. Made anew
// by scripts/world.ts, it is packed for the next release, whose name and hash go into ground.json.
//
//   npm run files              fetches it
//   npm run files -- pack      packs what is in public/map/, and says how to publish it

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const at = (path: string) => new URL(`../${path}`, import.meta.url).pathname;
const [MAP, NAMED, ARCHIVE] = [at("public/map/"), at("ground.json"), at("ground.tar")];
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

if (process.argv[2] === "pack") {
  const { regions } = JSON.parse(readFileSync(`${MAP}world.json`, "utf8")) as { regions: { made: string }[] };
  const release = `ground-${regions.map((r) => r.made.slice(0, 10)).sort().at(-1)}`;
  // Without this computer's names and notes: it is for everybody.
  execFileSync("tar", ["-cf", ARCHIVE, "--no-xattrs", "--owner", "root:0", "--group", "root:0", "-C", MAP, ...readdirSync(MAP).sort()]);
  writeFileSync(NAMED, `${JSON.stringify({ release, sha256: hash(readFileSync(ARCHIVE)) }, null, 2)}\n`);
  console.log(`ground.json names ${release} now. To publish it:\n  gh release create ${release} ground.tar --title "The ground as of ${release.slice(7)}" --notes "Read by scripts/world.ts; npm run files fetches it."`);
} else {
  const { release, sha256 } = JSON.parse(readFileSync(NAMED, "utf8")) as { release: string; sha256: string };
  const response = await fetch(`https://github.com/typester/bitdeck/releases/download/${release}/ground.tar`);
  if (!response.ok) throw new Error(`${release}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (hash(bytes) !== sha256) throw new Error(`${release} is not the one ground.json names`);
  if (existsSync(MAP)) rmSync(MAP, { recursive: true });
  mkdirSync(MAP, { recursive: true });
  writeFileSync(ARCHIVE, bytes);
  execFileSync("tar", ["-xf", ARCHIVE, "-C", MAP]);
  rmSync(ARCHIVE);
  console.log(`${release}: ${readdirSync(MAP).length} files`);
}
