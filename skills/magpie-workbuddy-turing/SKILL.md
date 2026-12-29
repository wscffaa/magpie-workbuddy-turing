---
name: magpie-workbuddy-turing
description: >-
  Install, configure, verify, or troubleshoot WorkBuddy CN Turing Shield X-Device-Token in Magpie.
  Covers macOS, Linux WSL2, headless Linux x86_64 with Wine, external token files for Linux arm64 or containers, and native Windows x64.
---

# WorkBuddy CN Turing Shield in Magpie

## Safety and scope

- Use the official WorkBuddy CN SDK from the local client, or the official SDK archive verified with SHA-256 by Linux setup. This repository ships zero proprietary binaries.
- Keep `workbuddy-ai` and API-key sessions on their existing request paths. A short-lived worker acquires the device token for CN and shares a four-minute in-memory cache across concurrent requests.
- Keep `servedGuard` strict. With the default `allow_free_alias` setting, a response that says it served a different model returns `503 model_swapped`. Magpie can try another account or provider.
- Keep OAuth credentials and device-token file contents out of logs and chats. Before running an install or uninstall command, confirm which Magpie instance and shim directory it will modify.

## Choose a platform and mode

| Host | Setup |
| --- | --- |
| macOS `darwin` (`arm64` or `x86_64`) | Install WorkBuddy CN at `/Applications/WorkBuddy.app`, Node.js 20+ and Xcode Command Line Tools. Run `bash install.sh`. Setup symlinks the local SDK and compiles `shim/cfpump.c` to drive `CFRunLoopRunInMode`. |
| Linux WSL2 | Install WorkBuddy CN and `node.exe` on the Windows host. Clone under `/mnt/c` so the Windows worker can access the checkout, then run `bash install.sh`. Setup detects the Windows install and uses WSL2 interop. |
| Standalone headless Linux `x86_64` (recommended) | Install Node.js 20+, `wine64`, `p7zip-full`, `curl`, `unzip` and `python3`, then run `bash install.sh`. Setup extracts the official ~2 MB `win32-x64` SDK from a SHA-256-verified installer, verifies official `node.exe` and invokes the SDK with an atomic file handoff. |
| Linux `arm64` or container with an authorized token file | Set `WORKBUDDY_DEVICE_TOKEN_FILE` in the Magpie process to a read-only mount containing the SDK-issued `v3:...` token or `{"token":"v3:..."}` JSON. The whole file must be at most 64 KiB. Refresh the file through its authorized producer. |
| Native Windows `x64` (experimental) | Install WorkBuddy CN, x64 Node.js 20+ and Magpie, then run `install.ps1`. Setup creates an NTFS junction and uses `fs.realpathSync.native` to canonicalize 8.3 paths. It can build the optional `shim/winpump.c` with MSVC or `clang-cl`. |

Use `WORKBUDDY_APP_PATH` to point at a non-default client installation and `WORKBUDDY_TURING_SHIM_DIR` to select a dedicated shim directory. After installing the provider plugin, disable the stock `@magpie-community/opencode-workbuddy-auth` in the same Magpie instance to avoid duplicate provider IDs. See the [installation commands](../../README.md#quick-start).

## Verification

```sh
npm test
npm run test:live
node --input-type=module -e 'import {getTuringStatus} from "./turing-token.mjs"; const {disabled, mode, cached} = getTuringStatus(); console.log({disabled, mode, cached})'
```

The unit suite uses fixtures. The live self-test requires a working local SDK and reports mode, token length and timing. To verify OAuth separately, check a user-authorized sign-in in Magpie. `getTuringStatus()` in a new process reports that process's cache status.

## Troubleshooting

- **`401` or `12153`** — Check the selected SDK and client installation. The five CN hooks cover OAuth and refresh (`call`), quota or check-in (`meterAsked`), `/v3/config`, speech and chat. Stagger re-logins, keep each account signed in to one client and avoid aggressive billing polling.
- **`503 model_swapped`** — Check requested and served model IDs. The default guard rejects `hy4.1-flash` → `hy4.1-flash-free` as an alias change. Follow the existing Magpie failover flow.
- **`token-file-invalid-size`** — Check for a regular file of 1 to 65,536 bytes. JSON formatting and trailing newlines count toward the limit.
- **Headless Wine startup** — Verify that setup ran `wineboot --init` for the dedicated Wine prefix. Check whether an inherited `LD_PRELOAD` affects Wine. Setup and the Wine worker clear it for their child processes.
- **Windows 8.3 path such as `RUNNER~1`** — Compare the canonical paths of the SDK and junction target with `fs.realpathSync.native`.
- **Older Magpie CLI** — `install.sh` and `install.ps1` inspect plugin help and use `plugin add` without `--yes` on older versions.
- **Remove the shim** — Verify the target of `WORKBUDDY_TURING_SHIM_DIR`, then run `npm run uninstall-shim`. Switch providers separately if required. See [rollback](../../SAFETY.md#instant-disable--rollback).
