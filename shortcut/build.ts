#!/usr/bin/env bun
// Builds the Sync Focus shortcut:
//   1. reads WORKER_URL / API_KEY from the repo-root .env
//   2. injects them into sync-focus.cherri (placeholders {{WORKER_URL}}, {{API_KEY}})
//   3. compiles with cherri (mise-managed), which signs via the Apple ID
//      logged into the Shortcuts app
//   4. opens the signed .shortcut for import (unless --no-open)
//
// Usage: bun run build        (production, WORKER_URL from .env)
//        bun run build devel  (local wrangler dev server, http://127.0.0.1:8787)
//        bun run build -- --no-open
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

function die(msg: string): never {
	console.error(`error: ${msg}`);
	process.exit(1);
}

// --- read repo-root .env ---
const envPath = join(root, ".env");
if (!existsSync(envPath)) {
	die("no .env at repo root — copy .env.example and fill in API_KEY + WORKER_URL");
}
const env: Record<string, string> = {};
for (const line of readFileSync(envPath, "utf8").split("\n")) {
	const trimmed = line.trim();
	if (!trimmed || trimmed.startsWith("#")) continue;
	const i = trimmed.indexOf("=");
	if (i > 0) env[trimmed.slice(0, i).trim()] = trimmed.slice(i + 1).trim();
}

const argv = process.argv.slice(2);
const devel = argv.includes("devel");
const noOpen = argv.includes("--no-open");

const API_KEY = env.API_KEY;
if (!API_KEY) die("API_KEY missing in .env");

const DEV_WORKER_URL = env.DEV_WORKER_URL ?? "http://127.0.0.1:8787";
const base = (devel ? DEV_WORKER_URL : env.WORKER_URL).replace(/\/$/, "");
if (!base) die(devel ? "DEV_WORKER_URL missing in .env" : "WORKER_URL missing in .env");
const url = `${base}/api/v1/focus`;

// --- inject placeholders ---
const source = readFileSync(join(here, "sync-focus.cherri"), "utf8")
	.replaceAll("{{WORKER_URL}}", url)
	.replaceAll("{{API_KEY}}", API_KEY);

mkdirSync(join(here, "dist"), { recursive: true });
const name = devel ? "sync-focus-devel" : "sync-focus";
const cherriPath = join(here, "dist", `${name}.cherri`);
writeFileSync(cherriPath, source);

// --- compile (cherri signs via `shortcuts sign` using the logged-in Apple ID) ---
const res = spawnSync("mise", ["x", "--", "cherri", cherriPath], {
	cwd: here,
	stdio: "inherit",
});
if (res.status !== 0) process.exit(res.status ?? 1);

const artifact = cherriPath.replace(/\.cherri$/, ".shortcut");
if (!existsSync(artifact)) die("cherri did not produce a .shortcut — did signing fail?");
console.log(`built ${artifact}`);
if (!noOpen) spawnSync("open", [artifact], { stdio: "inherit" });
