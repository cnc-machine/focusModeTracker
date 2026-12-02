#!/usr/bin/env bun
// Re-links Shortery's focus automations to a (freshly imported) shortcut.
//
// Shortery stores its automations as plain JSON:
//   ~/Library/Containers/com.shortery-app.Shortery/Data/Library/Application
//   Support/data.short
// Each focus automation references the bound shortcut by its workflow UUID
// (which matches ZWORKFLOWID in ~/Library/Shortcuts/Shortcuts.sqlite).
// Importing a rebuilt shortcut creates a NEW UUID, so after importing, the
// automations must be pointed at the new UUID. This script does that swap.
//
// Safety rails:
//   * validates the data.short shape before writing; refuses anything
//     unexpected
//   * writes a timestamped backup next to the original
//   * dry-run by default — pass --yes to apply
//   * read-only query of Shortcuts.sqlite (never writes it)
//
// Usage: bun run relink [shortcutName] [--yes]
//   shortcutName defaults to "sync-focus" (the name produced by build.ts).
//   Quits and relaunches Shortery around the edit so it picks up the file.
import { readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";

const home = homedir();
const argv = process.argv.slice(2);
const apply = argv.includes("--yes");
const nameArg = argv.find((a) => !a.startsWith("-"));
const shortcutName = nameArg ?? "sync-focus";

// SHORTERY_DATA overrides the config path (for testing only).
const dataShortPath =
	process.env.SHORTERY_DATA ??
	join(
		home,
		"Library/Containers/com.shortery-app.Shortery/Data/Library/Application Support/data.short",
	);
const shortcutsDb = join(home, "Library/Shortcuts/Shortcuts.sqlite");

function die(msg: string): never {
	console.error(`error: ${msg}`);
	process.exit(1);
}

// --- 1. find the target shortcut's workflow UUID ---
if (!existsSync(shortcutsDb)) die("Shortcuts database not found — is Shortcuts set up?");
const uuidRes = spawnSync(
	"sqlite3",
	[
		"-readonly",
		shortcutsDb,
		`SELECT ZWORKFLOWID, ZACTIONCOUNT, datetime(ZMODIFICATIONDATE+978307200,'unixepoch') FROM ZSHORTCUT WHERE ZNAME='${shortcutName.replace(/'/g, "''")}' ORDER BY ZMODIFICATIONDATE DESC;`,
	],
	{ encoding: "utf8" },
);
if (uuidRes.status !== 0 || !uuidRes.stdout.trim()) {
	die(`no shortcut named "${shortcutName}" found in Shortcuts`);
}
const [workflowId, actionCount, modified] = uuidRes.stdout.trim().split("\n")[0].split("|");
console.log(`target: "${shortcutName}" workflowID=${workflowId} (${actionCount} actions, modified ${modified})`);

// --- 2. load + validate data.short ---
if (!existsSync(dataShortPath)) {
	die("Shortery data.short not found — is Shortery installed and configured?");
}
let data: unknown;
try {
	data = JSON.parse(readFileSync(dataShortPath, "utf8"));
} catch {
	die("data.short is not valid JSON — refusing to touch it");
}
if (
	typeof data !== "object" ||
	data === null ||
	!Array.isArray((data as { shortcuts?: unknown }).shortcuts)
) {
	die("data.short does not have the expected shape ({shortcuts: [...]}) — refusing to touch it");
}
const entries = (data as { shortcuts: Record<string, unknown>[] }).shortcuts;

// Standard automation pair, mirroring the README's Shortery setup:
//   focus enabled  — "A Specific Focus is Active" (instant via Focus Filters)
//   focus disabled — "Any Focus / Inactive" (10s poll)
const STANDARD_AUTOMATIONS = [
	{ name: "focus enabled", focus: { anyFocusChange: false, isOn: true } },
	{ name: "focus disabled", focus: { anyFocusChange: true, isOn: false } },
];

// Fabricate an id in the shape Shortery itself generates
// (uuid-pid-8-byte-ms-epoch-hex). Verified honored by Shortery 1.x: entries
// created this way load, persist, and fire.
function fabricatedId(): string {
	const counterHex = BigInt(Date.now()).toString(16).toUpperCase().padStart(16, "0");
	return `${crypto.randomUUID().toUpperCase()}-${process.pid}-${counterHex}`;
}

function isFocusAutomation(e: unknown): boolean {
	return (
		typeof e === "object" &&
		e !== null &&
		typeof (e as { type?: { focus?: unknown } }).type?.focus === "object" &&
		typeof (e as { action?: { shortcut?: { shortcutID?: unknown } } }).action?.shortcut
			?.shortcutID === "string"
	);
}

const focusAutomations = entries.filter(isFocusAutomation);

// --- 3. plan ---
const changes: { name: string; from: string }[] = [];
for (const e of focusAutomations) {
	const e2 = e as { name?: string; action: { shortcut: { shortcutID: string } } };
	const sid = e2.action.shortcut.shortcutID;
	if (sid !== workflowId) changes.push({ name: e2.name ?? "(unnamed)", from: sid });
}

// create-if-missing: instantiate the standard pair when absent
const creations: { name: string; focus: unknown }[] = [];
for (const std of STANDARD_AUTOMATIONS) {
	if (!entries.some((e) => (e as { name?: string }).name === std.name)) {
		creations.push(std);
	}
}

if (changes.length === 0 && creations.length === 0) {
	console.log("all focus automations exist and already point at the target — nothing to do");
	process.exit(0);
}
for (const c of changes) console.log(`would re-bind "${c.name}": ${c.from} -> ${workflowId}`);
for (const c of creations)
	console.log(
		`would create "${c.name}" (type: ${JSON.stringify(c.focus)}) -> ${workflowId}`,
	);
if (!apply) {
	console.log("\ndry run — re-run with --yes to apply");
	process.exit(0);
}

// --- 4. apply ---
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backup = `${dataShortPath}.bak-${stamp}`;
copyFileSync(dataShortPath, backup);
console.log(`backup: ${backup}`);

for (const e of focusAutomations) {
	const e2 = e as { name?: string; action: { shortcut: { shortcutID: string } } };
	if (e2.action.shortcut.shortcutID !== workflowId) {
		e2.action.shortcut.shortcutID = workflowId;
	}
}
for (const c of creations) {
	entries.push({
		action: { shortcut: { shortcutID: workflowId } },
		cooldownSeconds: 1,
		enabled: true,
		id: fabricatedId(),
		name: c.name,
		parentID: null,
		runWhenLocked: true,
		type: { focus: { _0: c.focus } },
	});
}
writeFileSync(dataShortPath, JSON.stringify(data, null, 2));
console.log("data.short updated");

// --- 5. bounce Shortery so it re-reads the file ---
spawnSync("osascript", ["-e", 'quit app "Shortery"']);
spawnSync("sleep", ["2"]);
spawnSync("open", ["-a", "Shortery"]);
console.log("Shortery restarted");
