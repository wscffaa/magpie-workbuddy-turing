# Third-Party Notices

This repository adapts open-source software under the MIT License and interfaces strictly at runtime with software installed locally by the user.

## Upstream Open-Source Attribution

- **Package:** `@magpie-community/opencode-workbuddy-auth` (`0.2.92`)
- **Repository:** <https://github.com/magpie-community/plugins> (`packages/workbuddy`)
- **License:** MIT License
- **Files derived from upstream:** `index.mjs`, `opencode.mjs`, `opencode2.mjs`
- **Summary of modifications in `index.mjs`:**
  - Added `import { attachTuringToken, getTuringStatus } from "./turing-token.mjs"` at line 1.
  - Added `await attachTuringToken(site, headers, a)` at 4 outbound request sites: `meterAsked` (line 4706), `liveModels` (line 7072), `speech` (line 7820), and `chat` (line 8119).
  - Exported `attachTuringToken` and `getTuringStatus` on `_internal` (line 8709).

All other files (`turing-token.mjs`, `turing-worker.cjs`, `shim/*`, `scripts/*`, `install.sh`, `test/*`, graphics, and documentation) are authored for this integration.

## Runtime-Only External Software (Not Bundled)

- **WorkBuddy Desktop (`WorkBuddy.app`)** — proprietary software published by Tencent, **not** distributed, mirrored, or bundled by this repository. Users must install their own copy separately; `scripts/setup-shim.sh` creates local symlinks only.
- **CoreFoundation (`CoreFoundation.framework`)** — Apple macOS system framework linked dynamically on the user's machine during local compilation of `cfpump.node`.
