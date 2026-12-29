# Safety & Operational Boundaries

This document defines what `magpie-workbuddy-turing` touches, what it explicitly refuses to do, and how to roll back cleanly.

## What this plugin does

- Reuses `@magpie-community/opencode-workbuddy-auth@0.2.92` for WorkBuddy CN (`workbuddy`) and WorkBuddy AI (`workbuddy-ai`).
- Uses `scripts/setup-shim.sh` on **macOS** and **Linux `x86_64` / WSL2**. On **native Windows x64 (experimental)**, `scripts\setup-shim.ps1` links the installed WorkBuddy CN SDK, which the worker can also load directly. `WORKBUDDY_DEVICE_TOKEN_FILE` takes precedence over all SDK settings at runtime.
- Attaches `X-Device-Token` through five domestic `workbuddy` hooks.
  1. `meterAsked` — billing, quota, and daily check-in POST requests
  2. `liveModels` — `/v3/config` live model discovery
  3. `speech` — speech / transcription POST requests
  4. `chat` — chat completion requests
  5. `call` — OAuth sign-in and refresh on the domestic gateway. Requests carrying the device token reject redirects.
- `/v2/plugin/auth/state` and `/v2/plugin/auth/token` use the shared CN gateway before the account domain or enterprise identity is known, while `/v2/plugin/login/account` and `/v2/plugin/auth/token/refresh` skip device-token attachment for known enterprise and iOA accounts, international sessions and API keys, and `/v2/plugin/accounts` keeps its original headers.
- Strips mutually exclusive `X-Machine-ID` and `X-Session-ID` headers **only when** a valid domestic `X-Device-Token` is attached.
- Runs the native SDK inside a short-lived, isolated child Node.js process (`turing-worker.cjs`) with a 15s watchdog and 4m in-memory token cache (5m hard expiry, single-flight deduplication).

## What this plugin never does

- **Zero proprietary redistribution:** Does **not** bundle `turing_sdk.node`, `TuringShieldSDK.dll`, `turing-sdk-variant.json`, or any precompiled `.node`/`.dll`/`.exe` binary in git or releases. On Linux `x86_64`, `scripts/setup-shim.sh` fetches the official package directly from Tencent's update endpoint (`copilot.tencent.com/v2/update`) and verifies its SHA-256 on your own machine.
- **Zero telemetry or persistent token writes:** The plugin holds device tokens in memory and deletes the temporary Wine handoff file after reading it. The optional read-only `WORKBUDDY_DEVICE_TOKEN_FILE` input takes a regular file up to 64 KiB including its JSON envelope. The plugin leaves its production and rotation to the configured producer.
- **Zero international contamination:** `workbuddy-ai` (`site.ai === true`) and API-key sessions (`source === "key"`) are strictly exempt from device-token attachment.
- **Fail-closed variant check:** If `turing-sdk-variant.json` is present and not `"domestic"`, or if the JSON is corrupt, the worker refuses to mint a token. On native Windows, setup and runtime check both the SDK root and `build/Release`. Every variant file present must specify `"variant": "domestic"`.
- **No modifications to installed WorkBuddy clients.** The macOS shim uses symlinks and a locally compiled `cfpump.node`. The Windows shim uses a directory junction and an optional `winpump.node`. Keep `WORKBUDDY_TURING_SHIM_DIR` separate from WorkBuddy. Windows setup refuses to overwrite an unrecognized nonempty directory.

## Preventing `12153` refresh-token revocations

WorkBuddy issues single-use refresh tokens. Holding the **same domestic account** in two clients simultaneously (for example, Magpie **and** another desktop harness/plugin refreshing in parallel) can trigger `12153` session revocation.

- Keep each domestic WorkBuddy account signed in at **one client only**.
- Disable the stock `@magpie-community/opencode-workbuddy-auth` plugin before enabling this plugin.
- Recommended Magpie settings for multi-account stability: billing refresh interval `30` minutes, `routing=rotate`, `maxSessions=3`, `maxRPM=4~6` with smooth queuing.

## Instant disable & rollback

- Temporary kill-switch (no reinstall): set `MAGPIE_WORKBUDDY_DEVICE_TOKEN=0` and restart Magpie.
- Run `npm run uninstall-shim` from the project directory. On Windows, `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall-shim.ps1` removes only recognized shim files and the SDK junction. Direct SDK discovery remains available. On macOS and Linux, `bash scripts/uninstall-shim.sh` removes the entire shim directory.
- To switch back to upstream, run `magpie plugin off magpie-workbuddy-turing-auth` and then `magpie plugin on @magpie-community/opencode-workbuddy-auth`.
