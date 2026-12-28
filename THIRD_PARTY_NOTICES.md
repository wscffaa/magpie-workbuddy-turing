# Third-Party Notices

This repository adapts open-source software under the MIT License and interfaces strictly at runtime with software installed locally by the user.

## Upstream Open-Source Attribution

- **Package:** `@magpie-community/opencode-workbuddy-auth` (`0.2.92`)
- **Repository:** <https://github.com/magpie-community/plugins> (`packages/workbuddy`)
- **License:** MIT License
- **Files derived from upstream:** `index.mjs`, `opencode.mjs`, `opencode2.mjs`
- **Summary of modifications in `index.mjs`:**
  - Added domestic request hooks in `meterAsked`, `liveModels`, `speech` and `chat`, and exposed `attachTuringToken` and `getTuringStatus` on `_internal`.
  - Delegated Windows desktop and CLI version detection to `windows-client.mjs`.

All other files (`windows-client.mjs`, `turing-token.mjs`, `turing-worker.cjs`, `shim/*`, `scripts/*`, `install.sh`, `install.ps1`, `test/*`, graphics, and documentation) are authored for this integration.

## Runtime-Only External Software (Not Bundled)

- **WorkBuddy Desktop** — proprietary software published by Tencent, **not** distributed, mirrored, or bundled by this repository. macOS, native Windows and WSL2 use an installed copy. Standalone Linux setup downloads the SDK from Tencent and verifies it locally.
- **CoreFoundation (`CoreFoundation.framework`)** — Apple macOS system framework linked dynamically on the user's machine during local compilation of `cfpump.node`.
- **Win32 User32** — Windows system library linked during local compilation of the optional `winpump.node` (`shim/winpump.c`); N-API symbols are resolved dynamically from the running Node host.
