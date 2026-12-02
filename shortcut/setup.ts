#!/usr/bin/env bun
// Prerequisite checks for the shortcut build environment:
//   1. mise + the pinned Cherri version (via `mise install`)
//   2. Shortery installed (Mac App Store app — cannot be managed by mise,
//      so we verify presence instead of pinning)
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";

let failed = false;
function check(name: string, ok: boolean, hint: string) {
	if (ok) {
		console.log(`ok    ${name}`);
	} else {
		failed = true;
		console.error(`MISS  ${name}\n      ${hint}`);
	}
}

// 1. mise-managed tools (cherri, pinned in .mise.toml)
const mise = spawnSync("mise", ["install"], { cwd: import.meta.dir, stdio: "inherit" });
check(
	"cherri (via mise)",
	mise.status === 0 && spawnSync("mise", ["x", "--", "cherri", "--version"]).status === 0,
	"install mise (https://mise.run), then re-run this script",
);

// 2. Shortery (App Store app; trigger side)
const shorteryPaths = [
	"/Applications/Shortery.app",
	join(homedir(), "Applications/Shortery.app"),
];
check(
	"Shortery",
	shorteryPaths.some(existsSync),
	"install from the Mac App Store (trigger side; see README step 5)",
);

process.exit(failed ? 1 : 0);
