# Safety & Operational Boundaries

This document defines what `magpie-workbuddy-turing` touches, what it explicitly refuses to do, and how to roll back cleanly.

## What this plugin does

- Reuses `@magpie-community/opencode-workbuddy-auth@0.2.92` for WorkBuddy CN (`workbuddy`) and WorkBuddy AI (`workbuddy-ai`).
- On **macOS**, **Linux `x86_64` / WSL2**, and **Windows**, after running `scripts/setup-shim.sh` (or setting `WORKBUDDY_DEVICE_TOKEN_FILE`), attaches the `X-Device-Token` header minted by the official domestic WorkBuddy `turing_sdk.node` to four domestic `workbuddy` outbound paths only:
  1. `meterAsked` — billing, quota, and daily check-in POST requests
  2. `liveModels` — `/v3/config` live model discovery
  3. `speech` — speech / transcription POST requests
  4. `chat` — chat completion requests
- Strips mutually exclusive `X-Machine-ID` and `X-Session-ID` headers **only when** a valid domestic `X-Device-Token` is attached.
- Runs the native SDK inside a short-lived, isolated child Node.js process (`turing-worker.cjs`) with a 15s watchdog and 4m in-memory token cache (5m hard expiry, single-flight deduplication).

## What this plugin never does

- **Zero proprietary redistribution:** Does **not** bundle `turing_sdk.node`, `TuringShieldSDK.dll`, `turing-sdk-variant.json`, or any precompiled `.node`/`.dll`/`.exe` binary in git or releases. On Linux `x86_64`, `scripts/setup-shim.sh` fetches the official package directly from Tencent's update endpoint (`copilot.tencent.com/v2/update`) and verifies its SHA-256 on your own machine.
- **Zero telemetry or long-lived token files:** Device tokens stay in memory only (on Linux Wine mode, a single-use `0700` temp directory file is unlinked immediately before `spawnWorker` resolves); nothing is sent to any third-party host.
- **Zero international contamination:** `workbuddy-ai` (`site.ai === true`) and API-key sessions (`source === "key"`) are strictly exempt from device-token attachment.
- **Fail-closed variant check:** If `turing-sdk-variant.json` is present and not `"domestic"`, or if the JSON is corrupt, the worker refuses to mint a token.
- **No modifications to `WorkBuddy.app`:** The shim directory only holds symlinks and your locally compiled `cfpump.node`.

## Preventing `12153` refresh-token revocations

WorkBuddy issues single-use refresh tokens. Holding the **same domestic account** in two clients simultaneously (for example, Magpie **and** another desktop harness/plugin refreshing in parallel) can trigger `12153` session revocation.

- Keep each domestic WorkBuddy account signed in at **one client only**.
- Disable the stock `@magpie-community/opencode-workbuddy-auth` plugin before enabling this plugin.
- Recommended Magpie settings for multi-account stability: billing refresh interval `30` minutes, `routing=rotate`, `maxSessions=3`, `maxRPM=4~6` with smooth queuing.

## Instant disable & rollback

- Temporary kill-switch (no reinstall): set `MAGPIE_WORKBUDDY_DEVICE_TOKEN=0` and restart Magpie.
- Remove shim only: `bash scripts/uninstall-shim.sh`.
- Switch back to upstream: `magpie plugin off magpie-workbuddy-turing-auth && magpie plugin on @magpie-community/opencode-workbuddy-auth`.
