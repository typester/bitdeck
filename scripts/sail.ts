// Builds the planner of ways by sea (crates/sail) for the page. Needs Rust with its wasm32-unknown-unknown target:
// rustup target add wasm32-unknown-unknown

import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { homedir } from "node:os";

const crate = new URL("../crates/sail/", import.meta.url).pathname;
const target = "wasm32-unknown-unknown";
// Rust writes into the file where its own sources lie: not whose home that is.
const env = { ...process.env, RUSTFLAGS: `--remap-path-prefix=${homedir()}=/home -C strip=symbols` };
execFileSync("cargo", ["build", "--release", "--lib", "--target", target], { cwd: crate, env, stdio: "inherit" });
copyFileSync(`${crate}target/${target}/release/sail.wasm`, new URL("../src/sail/sail.wasm", import.meta.url));
