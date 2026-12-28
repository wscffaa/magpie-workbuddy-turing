# Safety & Operational Boundaries

This document defines what `magpie-workbuddy-turing` touches, what it explicitly refuses to do, and how to roll back cleanly.

The [Windows provider](windows/README.md) uses Tencent's official CodeBuddy Agent SDK for browser sign-in and chat. The SDK manages its own local credentials. At sign-in, Windows DPAPI protects the billing authorization for the current Windows user. Magpie stores the encrypted value alongside a connection marker. Quota refreshes use the original project's billing endpoints at `copilot.tencent.com` with redirects disabled. Removing the Magpie connection leaves the CLI session in place. The Windows plugin blocks local tool execution and returns requested functions to the calling client. The device-token and shim notes below describe the original macOS plugin.

## What this plugin does

- Reuses `@magpie-community/opencode-workbuddy-auth@0.2.92` for WorkBuddy CN (`workbuddy`) and WorkBuddy AI (`workbuddy-ai`).
- On **macOS**, when you explicitly build the local shim via `scripts/setup-shim.sh`, attaches the `X-Device-Token` header minted by your **own locally installed** official `WorkBuddy.app` (`turing_sdk.node`) to four domestic `workbuddy` outbound paths only:
  1. `meterAsked` — billing, quota, and daily check-in POST requests
  2. `liveModels` — `/v3/config` live model discovery
  3. `speech` — speech / transcription POST requests
  4. `chat` — chat completion requests
- Strips mutually exclusive `X-Machine-ID` and `X-Session-ID` headers **only when** a valid domestic `X-Device-Token` is attached.
- Runs the native SDK inside a short-lived, isolated child Node.js process (`turing-worker.cjs`) with a 15s watchdog and 4m in-memory token cache (5m hard expiry, single-flight deduplication).

## What this plugin never does

- **Zero proprietary redistribution:** Does **not** bundle `turing_sdk.node`, `turing-sdk-variant.json`, or any precompiled `.node` binary.
- **Zero telemetry or token persistence:** Device tokens stay in memory only; nothing is written to disk or sent to any third-party host.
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
