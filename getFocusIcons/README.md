# getFocusIcons

Renders every visible Focus mode configured on this Mac as tinted vector
icons (SVG) in all nine SF Symbol weights, plus a machine-readable index.

Prereqs: Swift Command Line Tools, and read access to
`~/Library/DoNotDisturb/DB/` (Full Disk Access may be needed).

```
make run        # release build + write ./output
```

or manually:

```
swift build -c release
.build/release/getFocusIcons
```

Optional `--output, -o <dir>` writes elsewhere; `-h` shows help. Exit codes:
`0` success, `1` error, `2` usage error.

## Output

```
output/
├── output.json
├── Away/
│   ├── ultralight.svg
│   ├── ...
│   └── black.svg
├── Do Not Disturb/
...
```

Every icon goes to `<name>/<weight>.svg` for weights `ultralight` through
`black`; folder names preserve spaces, `/` in names is replaced with `-`.

`output.json` is minified with deterministic key order and does not store
paths — they're derivable: `<dir of output.json>/<name>/<weight>.svg`.

```json
[
  {
    "name": "Available",
    "symbolImageName": "checkmark",
    "tintColorName": "systemGreenColor",
    "tintColorHex": "#28CD41",
    "weights": ["ultralight","thin","light","regular","medium","semibold","bold","heavy","black"]
  }
]
```

- Only modes with `visibility == 0` are rendered.
- The output directory is atomically replaced per run: a failed run leaves the
  previous output untouched.
- **Forced icons**: synthetic icons not tied to a Focus mode (currently
  `Available` and `Unknown`). Defined in `forcedModes` in `Sources/main.swift`;
  added only if no real mode uses the name.

## Prebuilt binary

`bin/getFocusIcons` is checked in — no build needed:

```
bin/getFocusIcons --output ./output
```

- **Universal**: arm64 + x86_64 slices, ~435 KB — plain git tracking, no LFS.
- **Dynamically linked** to system frameworks; needs a reasonably current
  macOS (Swift 6.x removed `-static-stdlib`).
- **Ad-hoc codesigned**: clear a downloaded copy's quarantine flag with
  `xattr -d com.apple.quarantine bin/getFocusIcons`.
- **Rebuild**: `make bin` (builds each arch into a scratch dir, stitches with
  `lipo`), then commit `bin/getFocusIcons`.

## Notes

- SF Symbols can't be exported as vectors through public API — every supported
  render path rasterizes. This tool reads the glyph's outline via the private
  `NSSymbolImageRep.outlinePath` accessor, and fails loudly if that stops
  working.
- Private glyphs from Apple's `CoreGlyphsPrivate.bundle` are preferred over the
  public SF Symbols API; this also covers newer symbols the public API can't
  resolve yet (e.g. `person.lanyardcard.fill`).
- Colours resolve against light appearance, matching how Focus icons present in
  the system UI.
- Relies on one private API; fine for local tools, not for the App Store.
- Tested on macOS 15.6.1.
