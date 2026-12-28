# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow `<upstream>-turing.<patch>`.

## [0.2.92-turing.1] - 2026-12-28

### Changed

- Synced upstream `@magpie-community/opencode-workbuddy-auth@0.2.92` (`bab2d78e`): bounded recursive `$ref` union folding (`foldRoom` / `folding` / `foldFields` in `objectRoot` and `fitTools`) so multiplying `$defs` tool schemas cannot stall the plugin host.
- Preserved all 4 surgical domestic `attachTuringToken` call sites (`meterAsked`, `liveModels`, `speech`, `chat`) unchanged.

## [0.2.91-turing.1] - 2026-12-27

### Added

- Isolated short-lived Node.js worker (`turing-worker.cjs`) and token manager (`turing-token.mjs`) for domestic WorkBuddy (`workbuddy`) `X-Device-Token` minting.
- Minimal 27-line macOS CoreFoundation `CFRunLoopRunInMode` N-API pump source (`shim/cfpump.c`) and wrapper (`shim/index.cjs`) so `turing_sdk.node` resolves outside Electron without hanging.
- One-command shim builder (`scripts/setup-shim.sh`), uninstaller (`scripts/uninstall-shim.sh`), and end-to-end installer (`install.sh`).
- Strict `workbuddy-ai` (international) and API-key session exemptions, plus fail-closed `turing-sdk-variant.json` check.
- 4-minute active token cache (5-minute hard cap), single-flight deduplication, 15s watchdog, and `MAGPIE_WORKBUDDY_DEVICE_TOKEN=0` kill-switch.
- Zero-hardware unit tests (`npm test`), live integration self-test (`npm run test:live`), and SHA-pinned GitHub Actions CI (`ubuntu-latest` + `macos-latest` `cfpump.c` compile check).
- Clean default shim location (`~/.local/share/magpie-workbuddy-turing-shim`) with automatic fallback to `~/.dsh/turing-sdk-macos-shim`.
- Custom vector plugin icons (`icon.svg` / `icon.png`), dark/light README SVGs, and bilingual docs (`README.md` / `README.zh.md`).

### Based On

- `@magpie-community/opencode-workbuddy-auth@0.2.91` (MIT) with 4 surgical `attachTuringToken` call sites (`meterAsked`, `liveModels`, `speech`, `chat`).
