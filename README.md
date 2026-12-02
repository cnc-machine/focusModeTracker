# focusModeTracker

Two related projects for tracking and visualising macOS Focus mode status:

- [`getFocusIcons/`](getFocusIcons/README.md) — Swift tool that renders every
  visible Focus mode (plus some extra icons) as multi-weight vector SVGs and 
  an `output.json` index.
- [`syncFocus/`](syncFocus/README.md) — Cloudflare Worker that accepts Focus
  pushes (timestamp + mode, stored in D1) and renders a public status page
  using the icons vendored from `getFocusIcons`' output.
- [`shortcut/`](shortcut/README.md) — Cherri source + bun build for the
  "Sync Focus" Shortcuts shortcut; triggered by Shortery, POSTs the current
  Focus mode to the worker.

## Running

From the repo root:

```
bun install        # installs syncFocus deps
bun run dev        # local wrangler dev server
bun run icons      # regenerate vendored icons (needs Full Disk Access)
bun run deploy     # deploy the worker + assets
```

Two files are untracked and must be created after cloning (templates provided):

- `.env` ← copy `.env.example`, set `API_KEY` (feeds `bun run secret` and `bun run dev`)
- `syncFocus/wrangler.jsonc` ← copy `syncFocus/wrangler.jsonc.example`, fill in `database_id` and routes
