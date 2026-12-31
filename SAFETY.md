# Safety & Operational Boundaries

These safety and rollback instructions apply to `magpie-workbuddy-turing` version `0.2.92-turing.6`.

## What this plugin does

- Reuses `@magpie-community/opencode-workbuddy-auth@0.2.92` for WorkBuddy CN (`workbuddy`) and WorkBuddy AI (`workbuddy-ai`).
- Uses `scripts/setup-shim.sh` on **macOS** and **Linux `x86_64` / WSL2**. On **native Windows x64 (experimental)**, `scripts\setup-shim.ps1` links the installed WorkBuddy CN SDK, which the worker can also load directly. `WORKBUDDY_DEVICE_TOKEN_FILE` takes precedence over all SDK settings at runtime.
- Attaches `X-Device-Token` through five domestic `workbuddy` hooks.
  1. `meterAsked` — billing, quota, and daily check-in POST requests
  2. `liveModels` — `/v3/config` live model discovery
  3. `speech` — speech / transcription POST requests
  4. `chat` — chat completion requests
  5. `call` — OAuth sign-in and refresh on the domestic gateway. Requests carrying the device token reject redirects.
- `/v2/plugin/auth/state` and `/v2/plugin/auth/token` use the shared CN gateway before the account domain or enterprise identity is known. With a known account, the five guarded paths use the device token for personal CN OAuth only. Enterprise accounts and endpoints, iOA, international sessions and API keys keep their existing authentication. `/v2/plugin/accounts` keeps its original headers.
- Strips mutually exclusive `X-Machine-ID` and `X-Session-ID` headers **only when** a valid domestic `X-Device-Token` is attached.
- Runs the native SDK inside a short-lived, isolated child Node.js process (`turing-worker.cjs`) with a 15s watchdog and 4m in-memory token cache (5m hard expiry, single-flight deduplication).

- The domestic model guard rewrites only known directional billing IDs to the requested model. A paid request can accept its base ID, which alone provides no proof of the billing tier. An explicit free ID for a paid request and any different model are rejected.

## What this plugin never does

- **Zero proprietary redistribution:** Does **not** bundle `turing_sdk.node`, `TuringShieldSDK.dll`, `turing-sdk-variant.json`, or any precompiled `.node`/`.dll`/`.exe` binary in git or releases. On Linux `x86_64`, `scripts/setup-shim.sh` fetches the official package directly from Tencent's update endpoint (`copilot.tencent.com/v2/update`) and verifies its SHA-256 on your own machine.
- **Zero telemetry or persistent token writes:** The plugin holds device tokens in memory and deletes the temporary Wine handoff file after reading it. The optional read-only `WORKBUDDY_DEVICE_TOKEN_FILE` input takes a regular file up to 64 KiB including its JSON envelope. The plugin leaves its production and rotation to the configured producer.
- **Zero international contamination:** `workbuddy-ai` (`site.ai === true`) and API-key sessions (`source === "key"`) are strictly exempt from device-token attachment.
- **Fail-closed variant check:** If `turing-sdk-variant.json` is present and not `"domestic"`, or if the JSON is corrupt, the worker refuses to mint a token. On native Windows, setup and runtime check both the SDK root and `build/Release`. Every variant file present must specify `"variant": "domestic"`.
- **No modifications to installed WorkBuddy clients.** The macOS shim copies the verified domestic SDK (about 2 MB) and compiles `cfpump.node` in its local directory. The Windows shim uses a directory junction and an optional `winpump.node`. Keep `WORKBUDDY_TURING_SHIM_DIR` separate from WorkBuddy. Windows setup refuses to overwrite an unrecognized nonempty directory.

## Preventing `12153` refresh-token revocations

WorkBuddy issues single-use refresh tokens. Holding the **same domestic account** in two clients simultaneously (for example, Magpie **and** another desktop harness/plugin refreshing in parallel) can trigger `12153` session revocation.

- Keep each domestic WorkBuddy account signed in at **one client only**.
- Disable the stock `@magpie-community/opencode-workbuddy-auth` plugin before enabling this plugin.
- Disable `magpie-workbuddy-plus` and sign out inside `WorkBuddy.app` for accounts used in Magpie. The macOS copy remains usable after the app is closed or removed.
- From the provider checkout, preview with `npm run configure-magpie -- --dry-run`. Quit Magpie and apply with `npm run configure-magpie`. The [examples](examples/magpie/) explain the 30-minute poll floor, ordered domestic routing, and request caps. The tuner stores pre-change copies outside the Magpie settings directory with mode `0600` on POSIX. These copies may contain private config.
- An install through the Plugins UI needs a separate shim or a current token file. Eligible CN requests stop before network I/O if device-token acquisition fails. Chat and speech return `503 turing_token_unavailable` and keep the OAuth sign-in. Run `bash install.sh` or `npm run setup-shim` (Windows: `install.ps1`), then `npm run test:live`.
- For a long-running Linux pool, Wine uses a virtualized fingerprint (roughly 1,070 token characters). A read-only `WORKBUDDY_DEVICE_TOKEN_FILE` can use current native SDK output from an authorized Mac or Windows producer (often around 1,180 characters). Use the same producer environment across restarts. Token length varies.

### 中文操作说明

- 在 Magpie 停用 `@magpie-community/opencode-workbuddy-auth` 和 `magpie-workbuddy-plus`，在 `WorkBuddy.app` 内退出 Magpie 使用的账号，避免争用一次性刷新令牌。macOS 安装脚本会复制约 2 MB 的国内版 SDK，关闭或移除桌面端后可继续使用。
- 在插件检出目录运行 `npm run configure-magpie -- --dry-run` 预览，退出 Magpie 后运行 `npm run configure-magpie` 应用。[配置示例](examples/magpie/README.zh.md)包含至少 30 分钟的查额度间隔、国内版顺序路由和限速。配置命令在 Magpie 目录外保存原配置副本，在 POSIX 系统上使用 `0600` 权限。请妥善保管可能含私有设置的副本。
- 通过插件界面安装后仍需设置桥接模块或有效的令牌文件。没有可用令牌时，受保护的国内版请求会在发送前停止。聊天和语音返回 `503 turing_token_unavailable`，保留 OAuth 登录。运行 `bash install.sh` 或 `npm run setup-shim`（Windows 用 `install.ps1`），再运行 `npm run test:live`。
- 长期运行的 Linux 账号池可通过 `WORKBUDDY_DEVICE_TOKEN_FILE` 只读挂载获授权的 Mac 或 Windows 主机持续更新的原生 SDK 令牌（常见约 1,180 字符），让签发环境保持一致。Wine 采用虚拟环境指纹，令牌约 1,070 字符。令牌长度会变化。

## Instant disable & rollback

- Set `MAGPIE_WORKBUDDY_DEVICE_TOKEN=0` and restart Magpie to temporarily disable attachment. `MAGPIE_WORKBUDDY_FAIL_OPEN=1` keeps attachment on and allows eligible requests to proceed when token acquisition fails. / 将 `MAGPIE_WORKBUDDY_DEVICE_TOKEN` 设为 `0` 并重启 Magpie 可临时关闭注入。将 `MAGPIE_WORKBUDDY_FAIL_OPEN` 设为 `1` 时会继续尝试获取令牌，获取失败后仍发送请求。
- Run `npm run uninstall-shim` from the project directory. On Windows, `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall-shim.ps1` removes only recognized shim files and the SDK junction. Direct SDK discovery remains available. On macOS and Linux, `bash scripts/uninstall-shim.sh` removes the entire shim directory.
- To switch back to upstream, run `magpie plugin off magpie-workbuddy-turing-auth` and then `magpie plugin on @magpie-community/opencode-workbuddy-auth`.
