---
name: magpie-workbuddy-turing
description: >-
  Install, configure, verify, or troubleshoot WorkBuddy CN Turing Shield X-Device-Token in Magpie.
  Covers macOS, Linux WSL2, headless Linux x86_64 with Wine, external token files for Linux arm64 or containers, and native Windows x64.
---

# WorkBuddy CN Turing Shield in Magpie

Provider release `0.2.92-turing.6`.

## Safety and scope

- Use the official WorkBuddy CN SDK from the local client, or the official SDK archive verified with SHA-256 by Linux setup. This repository ships zero proprietary binaries.
- Keep `workbuddy-ai` and API-key sessions on their existing request paths. A short-lived worker acquires the device token for CN and shares a four-minute in-memory cache across concurrent requests.
- The domestic OAuth state and token routes run before the account domain or enterprise identity is known. Once that context is available, only personal CN OAuth uses the device token. Enterprise and iOA requests keep their existing authentication, and the accounts list keeps its original headers.
- Keep `servedGuard` strict across models. The domestic default accepts known billing IDs for the requested model. Set `allow_free_alias` to `false` to require an exact ID.
- Keep OAuth credentials and device-token file contents out of logs and chats. Before running an install or uninstall command, confirm which Magpie instance and shim directory it will modify.

## Check out the provider

Skills CLI installs this skill. The provider commands run from the separate repository checkout. Install Node.js 20+ and the Magpie CLI first.

```sh
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git ~/.local/share/magpie-workbuddy-turing && cd ~/.local/share/magpie-workbuddy-turing
```

For WSL2, clone into a writable directory under `/mnt/c` and enter the checkout. For Windows, run `git clone https://github.com/wscffaa/magpie-workbuddy-turing.git` and `Set-Location magpie-workbuddy-turing` in PowerShell. Use that same checkout for the installer, tests, and uninstall command.

## Choose a platform and mode

| Host | Setup |
| --- | --- |
| macOS `darwin` (`arm64` or `x86_64`) | Install WorkBuddy CN at `/Applications/WorkBuddy.app`, Node.js 20+ and Xcode Command Line Tools. Run `bash install.sh`. Setup copies the verified domestic SDK (about 2 MB) to the local shim directory and compiles `shim/cfpump.c` to drive `CFRunLoopRunInMode`. |
| Linux WSL2 | Install WorkBuddy CN and `node.exe` on the Windows host. Clone under `/mnt/c` so the Windows worker can access the checkout, then run `bash install.sh`. Setup detects the Windows install and uses WSL2 interop. |
| Standalone headless Linux `x86_64` (recommended) | Install Node.js 20+, `wine64`, `p7zip-full`, `curl`, `unzip` and `python3`, then run `bash install.sh`. Setup extracts the official ~2 MB `win32-x64` SDK from a SHA-256-verified installer, verifies official `node.exe` and invokes the SDK with an atomic file handoff. |
| Linux `arm64` or container with an authorized token file | Use the token-file install steps below. The authorized producer supplies and rotates the SDK-issued token. |
| Native Windows `x64` (experimental) | Install WorkBuddy CN, x64 Node.js 20+ and Magpie, then run `install.ps1`. Setup creates an NTFS junction and uses `fs.realpathSync.native` to canonicalize 8.3 paths. It can build the optional `shim/winpump.c` with MSVC or `clang-cl`. |

Use `WORKBUDDY_APP_PATH` for a non-default client installation and `WORKBUDDY_TURING_SHIM_DIR` for a dedicated shim directory. See the [provider quick start](https://github.com/wscffaa/magpie-workbuddy-turing#quick-start).

### Install with a token file

Mount the official SDK-issued token read-only and replace the example path below with that mount. The file accepts plain `v3:...` or `{"token":"v3:..."}` JSON up to 64 KiB.

```sh
export WORKBUDDY_DEVICE_TOKEN_FILE=/run/secrets/workbuddy-device-token
bash install.sh
npm run test:live
```

The installer skips local shim setup, adds the provider through the Magpie CLI and runs the file-mode self-test. Set the same variable in the Magpie service or container environment and restart Magpie if it was already running. For long-running Linux pools, Wine uses a virtualized fingerprint (roughly 1,070 token characters). If an authorized Mac or Windows host can rotate its native SDK output (often around 1,180 characters), mount that output read-only to keep the producer environment stable. Token length cannot establish acceptance.

### Docker persistent deployment

The Plugins UI in `ghcr.io/yetone/magpie` installs the provider without Wine or the SDK. Container recreation removes dependencies installed only in the writable layer. Mount an authorized producer's rotating token directory read-only under `/config/` and set `WORKBUDDY_DEVICE_TOKEN_FILE` to the file inside that mount. On Linux x86_64, a derived image can provide `wine64` and seed the shim at `WORKBUDDY_TURING_SHIM_DIR=/config/magpie-workbuddy-turing-shim` on the mounted `/config` volume. Run `npm run test:live` inside the container with the same environment and mounts used by Magpie. See the [Docker deployment instructions](https://github.com/wscffaa/magpie-workbuddy-turing#docker-persistent-deployment).

The official image runs as non-root UID `65532`, so ensure the mounted directories remain traversable and the token file remains readable after every atomic replacement.

## Configure Magpie

From the provider checkout, preview the plan and check the listed warnings. Quit Magpie before applying.

```sh
npm run configure-magpie -- --dry-run
npm run configure-magpie
```

Select `--profile single` for four requests per minute or `--profile pool` for five. Auto-select uses the pool profile for two or more domestic accounts. The tuner sets ordered domestic routing with two concurrent sessions, keeps the usage poll interval at least 30 minutes, and enables domestic check-in. The [examples/magpie/ configuration pack](https://github.com/wscffaa/magpie-workbuddy-turing/tree/main/examples/magpie) explains the optional international fallback group and why the examples exclude `hy4.1-flash`.

Disable `@magpie-community/opencode-workbuddy-auth` and `magpie-workbuddy-plus` in the target Magpie instance. Sign out inside `WorkBuddy.app` for Magpie accounts so two clients cannot spend the same single-use refresh token. The macOS copy continues to work after closing or removing the app.

## Verification

```sh
npm test
npm run test:live
node --input-type=module -e 'import {getTuringStatus} from "./turing-token.mjs"; const {disabled, mode, cached} = getTuringStatus(); console.log({disabled, mode, cached})'
```

The unit suite uses fixtures. The live self-test uses either a local SDK (`native`, `wsl`, or `wine`) or `WORKBUDDY_DEVICE_TOKEN_FILE` (`file`). File mode expects an SDK-issued `v3:...` token of at least 1,000 characters and checks it locally. The result reports mode, token length and timing. To verify OAuth separately, check a user-authorized sign-in in Magpie. `getTuringStatus()` in a new process reports that process's cache status.

## Troubleshooting

> [!IMPORTANT]
> **Update the plugin when a WorkBuddy CN promotion changes.** The server can relabel free replies with `-free` and use the base ID for a `-paid` request. The guard returns `503 model_swapped` if it encounters an unrecognized response ID before relay. A sign-in failure is diagnosed separately using codes such as `401` or `12153`. Check the [published schedule and alias table](https://github.com/wscffaa/magpie-workbuddy-turing#workbuddy-cn-limited-time-free-schedule--billing-aliases). Update an existing release checkout with `git pull --ff-only && bash install.sh`, pull and run `install.ps1` on Windows, or follow this skill's installation steps for the target Magpie instance.

- **`401` or `12153`** — Check the selected SDK and client installation. The five CN hooks cover OAuth and refresh (`call`), quota or check-in (`meterAsked`), `/v3/config`, speech and chat. Stagger re-logins, keep each account signed in to one client and avoid aggressive billing polling.
- **`503 turing_token_unavailable`** — Eligible CN requests stop before sending and leave the saved OAuth sign-in in place. A Magpie Plugins UI install alone does not set up a usable local token source. From the provider checkout run `bash install.sh` or `npm run setup-shim` (Windows: `install.ps1`), then `npm run test:live`. In file mode, check the producer and mount.
- **`503 model_swapped`** — Check requested and served model IDs. Check whether `allow_free_alias` was explicitly turned off. A mismatch in the first model-bearing event returns 503, which lets Magpie try another account. A later mismatch aborts the stream.
- **`token-file-invalid-size`** — Check for a regular file of 1 to 65,536 bytes. JSON formatting and trailing newlines count toward the limit.
- **Headless Wine startup** — Verify that setup ran `wineboot --init` for the dedicated Wine prefix. Check whether an inherited `LD_PRELOAD` affects Wine. Setup and the Wine worker clear it for their child processes.
- **Windows 8.3 path such as `RUNNER~1`** — Compare the canonical paths of the SDK and junction target with `fs.realpathSync.native`.
- **Older Magpie CLI** — `install.sh` and `install.ps1` inspect plugin help and use `plugin add` without `--yes` on older versions.
- **Remove the shim** — From the provider checkout, verify the target of `WORKBUDDY_TURING_SHIM_DIR`, then run `npm run uninstall-shim`. See [rollback](https://github.com/wscffaa/magpie-workbuddy-turing/blob/main/SAFETY.md).
