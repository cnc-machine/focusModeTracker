# Focus Sync Shortcut

Source of truth for the **Sync Focus** Shortcuts shortcut, written in
[Cherri](https://github.com/electrikmilk/cherri) (an open-source programming
language that compiles to Shortcuts) and built with the bun scripts in this
folder. The compiled, signed `.shortcut` is imported into the Shortcuts app,
where it is triggered by [Shortery](https://apps.apple.com/app/shortery) —
a menu-bar app that runs shortcuts on Focus changes.

```
Shortery automation (trigger) ──▶ Sync Focus shortcut ──▶ syncFocus worker
      polls / Focus Filters            getFocusMode()         POST /api/v1/focus
                                       + POST with x-api-key
```

## How the shortcut works

The shortcut is deliberately **self-contained** — it does not consume
Shortery's trigger input:

1. `getFocusMode()` (first-party Shortcuts action, heritage: Workflow) reads
   the current Focus mode.
2. Empty result → `"null"`, otherwise the mode name.
3. `POST {"focus": "<mode>"}` to the worker's `/api/v1/focus` with the
   `x-api-key` header.

Keeping the shortcut input-agnostic means the same iCloud-synced shortcut
also works with **iOS Shortcuts automations** (Shortery is macOS-only), and
that the trigger and the payload can't drift apart.

Secrets are **not** stored in the committed source: `{{WORKER_URL}}` and
`{{API_KEY}}` placeholders are injected from the repo-root `.env` at build
time by `build.ts`.

## Shortery setup (the trigger side)

Prerequisites:

- **macOS 14.0+** (required for Shortery's focus mode trigger)
- [Shortery](https://apps.apple.com/app/shortery) (Mac App Store)
- **System Settings → Focus → Focus Status = On** (without this, third-party
  apps can't see Focus status at all)

Create **two automations** in Shortery, both pointing at the `Sync Focus`
shortcut:

| Automation | Mode | Is |
|---|---|---|
| `focus enabled` | A Specific Focus is Active | — |
| `focus disabled` | Any Focus | Inactive |

Both with `run when locked` enabled and a short cooldown.

### Per-mode Focus Filters (instant triggers)

"A Specific Focus is Active" fires instantly, but only when the system has
been told to involve Shortery for that specific mode. For **each** Focus
mode:

1. System Settings → Focus
2. Select a focus (i.e. Sleep)
3. Focus Filters → Add Filter… → Shortery
4. Choose the `focus enabled` automation
5. Done.

Without a filter, Shortery still picks up changes for that mode via its
**10-second poll** (the "Any Focus" path), so worst-case latency for
unconfigured modes is 10s; configured modes are instant.

> Why polling exists at all: macOS pushes Focus state changes only to
> Apple's own daemons (`usernoted`, `NotificationCenter`, and Messages'
> `imagent`). Every third-party data path (Shortery's availability-service
> polls, `INFocusStatusCenter`, the private `DNDStateService` XPC API) is
> either polled or gated behind Apple-issued entitlements — see the
> investigation notes in this repo's history. The 10-second poll is the
> practical ceiling for third parties on macOS, and the per-mode Focus
> Filter is the one sanctioned instant path.

## Building

From the repo root:

```
bun install          # once
bun run shortcut:build          # production (WORKER_URL from .env)
bun run shortcut:build:devel    # local wrangler dev server (127.0.0.1:8787)
```

or directly:

```
cd shortcut && bun run build
```

The build:

1. reads `API_KEY` + `WORKER_URL` from the repo-root `.env` (see
   `.env.example`)
2. injects them into `sync-focus.cherri` → `dist/`
3. compiles with Cherri (pinned in `.mise.toml`, installed via
   `mise install`), which **signs** the result through the Apple ID logged
   into the Shortcuts app (free account is sufficient)
4. opens the signed `.shortcut` for import

Importing creates a **new copy** of the shortcut (named after the `.cherri`
file — `sync-focus`); macOS Shortcuts offers no "Replace" on import, and
Shortery binds its automations to the shortcut's UUID, not its name. After
importing, re-link the Shortery automations to the new copy:

- **UI way**: edit each Shortery automation and pick the new shortcut
  (recommended — two clicks each), then delete the previous shortcut copy
  once the first sync verifies.
- **Script way**: `bun run relink [shortcutName] [--yes]` — quits Shortery,
  creates any missing standard focus automations, swaps stale workflow UUIDs
  for the current one (looked up by shortcut name from the Shortcuts
  database), and relaunches Shortery. Dry-run by default; backs up
  `data.short` before writing; validates the file shape and refuses to touch
  anything unexpected. Covers both the post-rebuild case (stale bindings)
  and fresh-Mac setup (no automations yet).

`bun run build:devel` builds a `Sync Focus Devel` variant pointing at the
local wrangler dev server (`bun run dev` at the repo root).

## Re-instantiating on a new Mac

1. **Install prerequisites**: bun, mise, then `bun install` at the repo root
   and `cd shortcut && bun run setup` (installs the pinned Cherri via mise).
2. **Sign in with an Apple ID**: open the Shortcuts app and make sure an
   Apple ID is logged in (System Settings → Apple ID) — shortcut signing
   requires it. A free account works.
3. **Copy `.env`** from `.env.example`, fill in `API_KEY` (same value as the
   worker's secret: `bun run secret` at the repo root) and `WORKER_URL`.
4. **Build + import**: `bun run shortcut:build` → the Shortcuts import
   dialog adds a new copy (named `sync-focus`). Re-link the two Shortery
   automations to it (UI way above), then delete any previous copy once a
   sync verifies. Optionally rename the new shortcut to taste.
5. **Install Shortery** (Mac App Store) and grant it Focus access when
   prompted (equivalent of System Settings → Notifications → Shortery →
   Share Focus Status).
6. **Create the two Shortery automations**: run `bun run relink --yes` —
   it creates `focus enabled` and `focus disabled` (see table above) bound
   to the imported shortcut. Shortery stores these in plain JSON at
   `~/Library/Containers/com.shortery-app.Shortery/Data/Library/Application
   Support/data.short` (shape: `{shortcuts: [{name, enabled, action:
   {shortcut: {shortcutID}}, type: {focus: {_0: {anyFocusChange, isOn}}}}]}`);
   the script creates entries with ids in the same shape Shortery generates
   (verified: Shortery loads, persists, and fires them). Prefer the UI if
   you're cautious — recreating two automations takes under a minute.
7. **Re-add per-mode Focus Filters** for each Focus mode (steps above).
   These live inside Apple's Focus database (Core Data, iCloud-synced) and
   cannot be scripted — the only remaining GUI step, ~15 seconds per mode.
8. **Verify**: toggle a Focus mode and watch
   `GET /api/v1/focus` (or the status page) update — instantly for filtered
   modes, within 10s otherwise.

## iOS

The shortcut syncs via iCloud and uses only first-party actions, so it runs
on iOS unchanged. Shortery doesn't exist there; use a Shortcuts **Personal
Automation** as the trigger instead (Automations → App or Focus triggers),
pointing at the same `Sync Focus` shortcut.

## Files

| File | Purpose |
|---|---|
| `sync-focus.cherri` | Shortcut source (secret placeholders only) |
| `build.ts` | Build script: `.env` injection → cherri → signed `.shortcut` |
| `relink.ts` | Re-binds (or creates) Shortery automations for the imported shortcut |
| `setup.ts` | Prerequisite checks: mise-managed Cherri + Shortery presence |
| `.mise.toml` | Pins the Cherri version for `mise install` |
| `dist/` | Build output (gitignored) |
