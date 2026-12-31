<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.svg" />
    <img src=".github/assets/hero-light.svg" alt="magpie-workbuddy-turing logo and tagline" width="600" />
  </picture>

  <p><strong>WorkBuddy CN personal accounts in Magpie on macOS, Windows x64 (experimental), Linux, WSL2 and Docker.</strong> International <code>workbuddy-ai</code>, enterprise and iOA accounts use their own authentication.</p>

  <p>
    <a href="https://github.com/wscffaa/magpie-workbuddy-turing/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/wscffaa/magpie-workbuddy-turing/ci.yml?style=flat-square&label=CI" alt="CI status" /></a>
    <a href="https://github.com/wscffaa/magpie-workbuddy-turing/releases"><img src="https://img.shields.io/github/v/release/wscffaa/magpie-workbuddy-turing?style=flat-square&color=2563eb" alt="Latest release" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/wscffaa/magpie-workbuddy-turing?style=flat-square&color=0f766e" alt="License" /></a>
    <img src="https://img.shields.io/badge/macOS-arm64%20%7C%20x86__64-111827?style=flat-square" alt="macOS supported" />
    <img src="https://img.shields.io/badge/Linux-x86__64%20%7C%20WSL2-1d4ed8?style=flat-square" alt="Linux supported" />
    <a href="#3-windows-x64-experimental"><img src="https://img.shields.io/badge/Windows%20x64-experimental-0078d4?style=flat-square" alt="Windows x64 (experimental)" /></a>
    <a href="https://linux.do"><img src="https://img.shields.io/badge/Community-LINUX%20DO-0f172a?style=flat-square" alt="LINUX DO Community" /></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Magpie-plugin-6d28d9?style=flat-square" alt="Magpie plugin" />
    <img src="https://img.shields.io/badge/OpenCode-compatible-0284c7?style=flat-square" alt="OpenCode compatible" />
    <img src="https://img.shields.io/badge/WorkBuddy%20CN-X--Device--Token-059669?style=flat-square" alt="WorkBuddy CN" />
    <img src="https://img.shields.io/badge/WorkBuddy%20AI-untouched-475569?style=flat-square" alt="WorkBuddy AI untouched" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square" alt="Node.js 20+" />
  </p>

  <p>
    <a href="#workbuddy-cn-limited-time-free-schedule--billing-aliases">Free Model Schedule</a> ·
    <a href="#dec-25-tencent-turing-shield-analysis">Dec 25 Turing Shield Analysis</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#agent-skill--copy-to-agent">Agent Skill</a> ·
    <a href="#what-this-plugin-changes">What Changed</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="SAFETY.md">Safety</a> ·
    <a href="SECURITY.md">Security</a> ·
    <a href="THIRD_PARTY_NOTICES.md">Notices</a> ·
    <a href="CONTRIBUTING.md">Contributing</a>
    <br />
    <a href="README.md">中文</a> | <strong>English</strong>
  </p>
</div>

<a id="workbuddy-cn-limited-time-free-schedule--billing-aliases" name="workbuddy-cn-limited-time-free-schedule--billing-aliases"></a>

## WorkBuddy CN New Year Free Models in Magpie

Tencent WorkBuddy CN offers 0-credit inference on **DeepSeek-V4.1-Flash**, **GLM-5.3-Flash** and **Hy4.1-Flash** during the windows below. With the [platform setup](#install) for macOS, Windows x64 (experimental), Linux, WSL2 or Docker, `magpie-workbuddy-turing` (`v0.2.92-turing.6+`) can reduce failures caused by a missing local device token by attaching an official SDK-issued `X-Device-Token` (minted locally or read from a mounted file, with `503 turing_token_unavailable` if unavailable). This does not guarantee that WorkBuddy accepts the token, keeps the sign-in alive, or avoids `401` / `12153`. It also restores the requested model ID for known `-free` / `-paid` billing pairs by default (`503 model_swapped` for cross-model replies caught before relay).

Catalog rates and upstream response IDs come from the December 31, 2026 WorkBuddy CN `/v3/config` snapshot and chat responses. Hy4.1-Flash was already on promotion at the time.

| Model | Magpie model ID (free / paid) | Catalog rate (free / paid) | Upstream `model` (free / paid) | Official CN free window (UTC+8) |
| --- | --- | ---: | --- | --- |
| **DeepSeek-V4.1-Flash** | `workbuddy/deepseek-v4.1-flash` / `workbuddy/deepseek-v4.1-flash-paid` | 0 / 0.11 | `deepseek-v4.1-flash-free` / `deepseek-v4.1-flash` | **2026-12-31 to 2027-01-14** |
| **GLM-5.3-Flash** | `workbuddy/glm-5.3-flash` / `workbuddy/glm-5.3-flash-paid` | 0 / 0.08 | `glm-5.3-flash-free` / `glm-5.3-flash` | **2026-12-31 to 2027-01-14** |
| **Hy4.1-Flash** | `workbuddy/hy4.1-flash` / `workbuddy/hy4.1-flash-paid` | 0 / 0.03 | `hy4.1-flash-free` / `hy4.1-flash` | **2026-12-31 to 2027-01-31** |

- **AI setup.** Run `npx skills add wscffaa/magpie-workbuddy-turing` or use [Copy-to-Agent](#copy-to-agent). Sign out of the same CN account in the official desktop client. After quitting Magpie, run `npm run configure-magpie` from the provider checkout for `routing: order`, 2 concurrent sessions and at least 30 minutes between quota refreshes.
- **Promotion updates.** When Tencent starts, rotates or ends a promotion or changes a billing ID, pull the latest release checkout with `git pull --ff-only`, then rerun `bash install.sh` or `.\install.ps1` on Windows to pick up the verified mappings.
- **Billing and allowances.** The `-paid` requests and regular quota models use their catalog rates. WorkBuddy controls eligibility, daily allowances and actual billing. [December 31 announcement coverage](https://www.ithome.com/1/050/193.htm), [Tencent Hy4.1 Flash launch notice](https://developer.cloud.tencent.com/article/2820650?policyId=1004).

---

## Dec 25 Tencent Turing Shield Analysis

Starting **December 25, 2026**, public reports described a pattern in which daily check-in still succeeded while chat requests returned `401` and later `12153: refresh token revoked`. This section records the request-shape comparison and public reproductions available to this repository. It does not establish why WorkBuddy revoked a sign-in and does not promise that sign-ins will stay alive.

1. **Gateway enforcement of Tencent Turing Shield (`X-Device-Token`):**
   Domestic `WorkBuddy` (`5.13.x`, now targeting `www.workbuddy.cn`) ships a native addon at `native/turing-sdk/build/Release/turing_sdk.node` (`TuringShield`, marked `"variant": "domestic"` in `turing-sdk-variant.json`). On outbound `chat`, `billing`, `/v3/config`, and `speech` calls, the client attaches a ~1,130–1,220-character `v3:...` token (valid for ~5 minutes) in `X-Device-Token` and omits synthetic machine headers. Stock `@magpie-community/opencode-workbuddy-auth` is pure JS: it sends no `X-Device-Token` and shares a single `machineOf()` `X-Machine-ID` across accounts. After the Dec 25 tightening, requests in this shape may receive `401`; WorkBuddy decides whether a session is revoked, and this comparison alone cannot establish the revocation cause.
2. **Why macOS and Linux both needed dedicated runtime bridges:**
   - **macOS (`arm64` / `x86_64`):** Calling `fetchDeviceToken()` outside Electron in plain Node.js or Bun hangs for 15 seconds because macOS `TuringShield` dispatches `NSURLSession` / GCD completion callbacks onto `CFRunLoopGetMain()`, which `libuv` (`kqueue`) does not pump. This plugin compiles a small `CFRunLoopRunInMode` helper (`shim/cfpump.c`) locally with `clang` and mints tokens in ~300–500 ms.
   - **Linux (`x86_64` standalone / Docker / WSL2):** Tencent only ships `darwin` and `win32-x64` `TuringShield` binaries (`process.platform === 'darwin' || process.platform === 'win32'`), with no native Linux ELF `.node`. On **WSL2**, this plugin automatically reuses your Windows host's `WorkBuddy` and `node.exe` across `/mnt/c`. On **headless standalone Linux `x86_64`**, `scripts/setup-shim.sh` queries Tencent's official update feed, verifies SHA-256, extracts only the ~2 MB `native/turing-sdk` directory (discarding the installer immediately), pairs it with SHA-256-verified official `node.exe` (`v22.21.1`) under headless `wine64`, and mints genuine `v3:...` device tokens (verified end-to-end on Ubuntu 24.04 `x86_64`).
3. **Separate refresh concurrency, rate limits and host failures from the device-token path:**
   - **Concurrent refresh is a client-side race risk, not a confirmed vendor revocation cause:** refresh tokens are normally treated as single-use. If Magpie, the official desktop app, DeepSeek Harness (DSH), or an older check-in plugin renews the same account at the same time, competing requests may occur. When the response contains explicit `12153` revocation text, stop repeated refreshes for that account and re-authorize it. Do not infer that every server-side revocation was caused by concurrency.
   - **Keep `429` / `11140` separate from sign-in revocation:** aggressive usage polling, high per-account request rates, or batch re-logins during cooldowns can produce rate limiting or account restrictions. Slow down and wait. Do not use repeated re-login attempts as a probe, and do not classify `429` as `12153`.
   - **Record network, device and host responsibility separately:** timeouts, TLS/proxy errors, `ECONNRESET`, and Docker/WSL2/Wine runtime failures do not by themselves prove a revoked account. `turing_token_unavailable` points more toward local SDK, mounted-file, permission or host-runtime readiness. Token length and a passing local `test:live` do not prove that WorkBuddy will accept the token.

The domestic gateway may require a device token on protected OAuth sign-in and refresh requests. When the plugin cannot obtain one locally, it stops the eligible request by default, while WorkBuddy remains the authority for token validity and OAuth session state.

The public reports, code comparisons and local records available here do not establish why Tencent revoked a sign-in. Preserve an unverified status when results differ across platforms, exits or deployments.


## 401/12153 handling and recovery verification<a id="401-12153-handling-and-recovery" name="401-12153-handling-and-recovery"></a>

Missing device tokens, expired sign-ins, rate limits and host-network failures can look similar. This plugin can report local state only. It cannot determine why WorkBuddy revoked a sign-in and it does not provide a Tencent support guarantee.

- **Refresh failures.** HTTP `429`, `5xx` and network errors are temporary. For other refresh errors, `invalid_grant` alone indicates an expired sign-in. The word `revoked` (as in `refresh token revoked`) requires either code `12153` or HTTP `401`. Code `12153` alone does not establish revocation.
- **Recovery.** Once the sign-in has expired, stop repeated refreshes and rotation for that account. Close other clients, re-authorize only that account in the official WorkBuddy app or sign-in page, make one low-rate request, then run `npm run test:live` to verify local token reading. `test:live` cannot prove server acceptance.
- **Busy renewal lock.** The plugin keeps the sign-in and can still use a valid access token for the same account. If the token has expired, chat returns `503 renewal_pending` locally. Retry later.
- **Plain `401`.** Without explicit revocation text, use one bounded refresh attempt and backoff. Do not mark an account revoked from the HTTP status alone, and do not classify a local network failure as sign-in loss.
- **`429` / `11140`.** Keep these as separate rate-limit or account-restriction classes. Stop adding load and batch re-logins, wait for cooldown and reduce request frequency. Do not use repeated sign-ins as a probe.
- **Network and host responsibility.** Check egress, processes, mounts and permissions for timeouts, TLS/proxy errors, `ECONNRESET`, Docker/WSL2/Wine failures. For `turing_token_unavailable`, first check whether the SDK, shim directory and token file are ready in the host environment.
- **Contact official support after recovery fails.** If the official single-account re-authorization still produces explicit revocation text in the official app or sign-in page, use the official WorkBuddy app or website support entry. Do not send access tokens, refresh tokens, device tokens, cookies, phone numbers, email addresses, IPs or complete logs.

Use this redacted troubleshooting template. Record categories and times only, never credential values.

```text
Time with timezone:
WorkBuddy / plugin / Magpie versions:
CN or international edition:
Platform and deployment: macOS / Windows / Linux / WSL2 / Docker
Account scope: one account; one active client only: yes / no
Timeline: official sign-in complete -> first success -> first error
Error class: HTTP status, code and whether invalid_grant/revoked appears
Network and host: direct/proxy/TUN; container or Wine/WSL2; SDK/mount check category
Recovery tried: stopped repeated refresh, official single-account re-authorization, low-rate request
Result: recovered / still failing / official support needed
```

<details>
<summary><strong>Recorded troubleshooting results (not a general guarantee)</strong></summary>

- **Creating `ck_` / `pt_` API keys on free personal accounts:** `www.workbuddy.cn/profile/keys` is restricted to paid and enterprise plans.
- **Keeping official `WorkBuddy.app` open on the same account to "keep it alive":** Accelerates single-use refresh-token collisions and signs both clients out faster.
- **Porting Windows-only scripts directly to macOS or Linux:** macOS times out after 15 seconds without pumping `CFRunLoopGetMain()`; Linux has no ELF `turing_sdk.node`, and piping `process.stdout` from Windows `node.exe` under headless Wine throws `libuv` `EBADF` (solved here via an ephemeral `0700` file channel unlinked immediately on read).

</details>

---

<table>
  <tr>
    <td width="58%">
      <img src=".github/assets/showcase-magpie-ui.png" alt="Magpie plugin status and 19-hour macOS high-load verification across 4 CN accounts" width="100%" />
    </td>
    <td width="42%">
      <h3>Observed on macOS arm64 &amp; Ubuntu 24.04 x86_64</h3>
      <p>Zero proprietary binaries are stored in this repository: macOS copies the locally installed domestic SDK to the shim directory; standalone Linux <code>x86_64</code> fetches and SHA-256-verifies the official SDK directly from Tencent on your own machine.</p>
      <p><strong>Historical observation: 19-hour continuous DSH run via Magpie (4 CN accounts):</strong> <strong>1.02B tokens</strong> (98.5% KV Cache hit), <strong>3,314 / 3,334 <code>HTTP 200</code></strong> (99.4%), with <strong>0</strong> <code>401</code> / <code>12153</code> sign-in drops in that run. This describes that account, platform and time window only. It is not a guarantee for future runs or other deployments.</p>
    </td>
  </tr>
</table>

> [!IMPORTANT]
> This fork (`0.2.92-turing.6`) builds on [`@magpie-community/opencode-workbuddy-auth@0.2.92`](https://github.com/magpie-community/plugins) (MIT). The package ships source without Tencent binaries or account credentials.

## What This Plugin Changes

| Area | Details |
|---|---|
| **macOS + Linux (`x86_64` / WSL2) support** | macOS drives `CFRunLoopRunInMode` via `shim/cfpump.c`; WSL2 bridges directly to host Windows `WorkBuddy`; standalone Linux `x86_64` runs the SHA-256-verified official `win32-x64` SDK via headless `wine64` |
| **Native Windows x64 (experimental)** | Detects the installed WorkBuddy client version and local CN SDK, with an optional Win32 message pump (`shim/winpump.c`) |
| **5 domestic request hooks** | Attaches `X-Device-Token` for OAuth sign-in and refresh (`call`), billing and check-in (`meterAsked`), `/v3/config`, speech and chat. Clears conflicting `X-Machine-ID` / `X-Session-ID` headers when a device token is attached. |
| **Leaves `workbuddy-ai` untouched** | International `workbuddy-ai` and API-key sessions skip device-token logic completely; non-`domestic` SDK variants fail closed |
| **4-minute in-memory cache** | Caches the token in memory for 4 minutes (5-minute hard cap, no persistent token files, single-flight deduplication, child-process timeout guard) |
| **Synced with upstream `0.2.92`** | Includes bounded recursive `$ref` union folding (`foldRoom` / `folding` / `foldFields`) so deep `$defs` tool schemas finish in ~2 ms |
| **Served-model guard** | See the [free-model schedule and billing aliases](#workbuddy-cn-limited-time-free-schedule--billing-aliases). Unknown mismatches return `503 model_swapped` before relay or abort an open stream. Set `allow_free_alias` to `false` to require exact IDs. |
| **No binary redistribution** | Ships source only (CI blocks `.node` files). macOS, Windows and WSL2 use an installed SDK. Standalone Linux downloads and verifies the SDK locally |

## How It Works

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/arch-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/arch-light.svg" />
    <img src=".github/assets/arch-light.svg" alt="Request flow: Magpie plugin calls an isolated subprocess linked to the official Turing Shield SDK" width="100%" />
  </picture>
</div>

On Linux, WSL2 invokes the official Windows SDK on the host. Standalone `x86_64` runs the verified SDK via Wine, and `arm64` or containers can read a mounted device-token file from an authorized producer.

<a id="install" name="install"></a>

## Quick Start

### 1. macOS (`arm64` / `x86_64`)

Prerequisites: domestic `WorkBuddy.app` installed at `/Applications/WorkBuddy.app`, Node.js `>= 20`, and Xcode Command Line Tools (`xcode-select --install`).

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

### 2. Linux (WSL2, standalone `x86_64`, and token file)

- **WSL2:** Install WorkBuddy CN and `node.exe` on the Windows host. Clone the repo under `/mnt/c`, then run `bash install.sh`. WSL2 interop runs the SDK directly without Wine.
- **Standalone headless Linux `x86_64` (recommended):** Install `wine64` and `p7zip-full`, then run `bash install.sh`. Setup extracts the official ~2 MB SDK from a SHA-256-verified installer and verifies official `node.exe`. The worker returns the SDK-issued `v3:...` token through an atomic file handoff.
- **Linux `arm64` or container:** Set `WORKBUDDY_DEVICE_TOKEN_FILE` in Magpie's environment to a read-only mount with an SDK-issued `v3:...` token. The file can be plain text or `{"token":"v3:..."}` JSON and must fit within 64 KiB.

Install these packages on standalone Ubuntu or Debian `x86_64`.

```bash
sudo apt-get update && sudo apt-get install -y wine64 p7zip-full curl unzip python3
```

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

For token-file mode, clone the provider and run the following from its checkout. Use the path to your read-only mount.

```bash
export WORKBUDDY_DEVICE_TOKEN_FILE=/run/secrets/workbuddy-device-token
bash install.sh
npm run test:live
```

`install.sh` skips local SDK shim setup, adds the provider through the Magpie CLI, and runs the self-test. The file-mode self-test expects a `v3:...` token of at least 1,000 characters. Set the same variable in the Magpie service or container environment and restart Magpie if it is already running.

### 3. Windows x64 (experimental)

Install WorkBuddy CN, standalone x64 Node.js `>= 20` and the Magpie CLI. **Token generation with the real Windows SDK remains unverified.**

```powershell
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
# $env:WORKBUDDY_APP_PATH = 'D:\Apps\WorkBuddy'
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

`install.ps1` sets up the shim, adds the plugin to Magpie and runs the live test. For a custom installation, set `WORKBUDDY_APP_PATH` to the folder containing `resources`. To install just the shim, run `npm run setup-shim`. Setup creates a junction to the native module directory under `resources\app.asar.unpacked\native\turing-sdk`. It builds the optional `winpump.node` with MSVC or `clang-cl` when available. Without a compiler, the Node worker calls the SDK directly.

### All platforms

Disable the stock plugin afterwards so both plugins do not register the same `workbuddy` provider ID:

```bash
magpie plugin off @magpie-community/opencode-workbuddy-auth
```

<a id="copy-to-agent" name="copy-to-agent"></a>

## Agent Skill & Copy-to-Agent

Install the [cross-host skill](skills/magpie-workbuddy-turing/SKILL.md) with the Skills CLI or add the marketplace in Claude Code.

```bash
npx skills add wscffaa/magpie-workbuddy-turing
```

```text
/plugin marketplace add wscffaa/magpie-workbuddy-turing
```

On Claude Code 2.1.275 or later, you can install from the marketplace in one step.

```text
/plugin install magpie-workbuddy-turing --marketplace wscffaa/magpie-workbuddy-turing
```

You can also paste this prompt into your coding agent and add your preferred reply language.

```text
Install wscffaa/magpie-workbuddy-turing in Magpie. Check the platform, Node.js 20+, and which Magpie instance will be changed.
1. macOS uses WorkBuddy CN in /Applications/WorkBuddy.app and clang. WSL2 uses WorkBuddy CN and node.exe on the Windows host, with the checkout under /mnt/c. Standalone Linux x86_64 uses wine64, 7z, curl, unzip, and python3. Run bash install.sh on these platforms.
2. Native Windows x64 uses WorkBuddy CN and x64 Node.js. Run install.ps1 and report any SDK or junction errors. On Linux arm64 or in a container, point WORKBUDDY_DEVICE_TOKEN_FILE at a read-only mount with an authorized SDK-issued token file of at most 64 KiB, then run bash install.sh from the provider checkout.
3. Disable @magpie-community/opencode-workbuddy-auth and magpie-workbuddy-plus in that Magpie instance. Sign out inside WorkBuddy.app for accounts used in Magpie. Preview with npm run configure-magpie -- --dry-run and apply with npm run configure-magpie after quitting Magpie.
4. Run npm test and npm run test:live. Report the pass status and timings. Keep account and device tokens out of the output.
```

## Recommended Magpie Settings

From the provider checkout, preview the changes, quit Magpie, then apply them.

```sh
npm run configure-magpie -- --dry-run
npm run configure-magpie
```

The command keeps usage polls at least 30 minutes apart and enables domestic check-in. Domestic accounts use ordered routing with two concurrent sessions and four requests per minute for zero or one account, or five for two or more. Use `--profile single` or `--profile pool` to choose explicitly. The [configuration examples](examples/magpie/README.md) show every field, optional international fallback, and how local backups work.

> [!WARNING]
> Installing through Magpie's Plugins UI still requires a working shim or a device-token file. Run `npm run setup-shim` from the checkout (or run the platform installer) and verify with `npm run test:live`. With no usable token, eligible domestic requests stop before sending. Chat and speech return `503 turing_token_unavailable` and keep the saved sign-in.

- **Use one client per account.** Disable `@magpie-community/opencode-workbuddy-auth` and `magpie-workbuddy-plus` in Magpie. Sign out inside `WorkBuddy.app` for accounts you use in Magpie so the clients cannot spend the same single-use refresh token.
- **macOS.** Setup copies the verified domestic SDK (about 2 MB) into the local shim directory. After sign-out, the app can stay closed. Removing it later leaves the shim usable.
- **Long-running Linux pools.** Wine uses a virtualized fingerprint and can produce a roughly 1,070-character token. If an authorized Mac or Windows producer can keep tokens current, mount its native SDK output (often around 1,180 characters) read-only via `WORKBUDDY_DEVICE_TOKEN_FILE` to keep the producer environment stable across Linux restarts. Token lengths vary and do not predict acceptance.

### Docker persistent deployment

The Plugins UI in `ghcr.io/yetone/magpie` installs the JavaScript provider. Wine and the domestic SDK need separate setup. Dependencies installed in a running container's writable layer disappear when the container is recreated. A saved OAuth sign-in can still appear before chat is ready.

- **Read-only token mount.** Have an authorized SDK producer keep the token file current. Mount its directory read-only under `/config/` so atomic file replacements are visible inside the container. Set `WORKBUDDY_DEVICE_TOKEN_FILE=/config/workbuddy-runtime/device-token` in the Magpie service environment. The official image runs as non-root UID `65532`, so keep every replacement file readable and its directories traversable by that user, for example with GID `65532`, file mode `0640` and directory mode `0750`.
- **Derived Linux x86_64 image.** Bake in `wine64` and provision the shim with `WORKBUDDY_TURING_SHIM_DIR=/config/magpie-workbuddy-turing-shim`. A volume mounted on `/config` covers files baked into that path. Seed the shim into the mounted volume from the image or run setup against the volume during deployment.

Run `npm run test:live` from the provider checkout inside the container with the service's environment and mounts before routing chat to it.

## FAQ

<details>
<summary><strong>Environment variables, Linux arm64 token-file mode, temporary disable &amp; uninstall</strong></summary>

| Variable | Default | Purpose |
|---|---|---|
| `MAGPIE_WORKBUDDY_DEVICE_TOKEN` | enabled | Set `0` / `false` / `off` to disable device-token attachment temporarily |
| `MAGPIE_WORKBUDDY_FAIL_OPEN` | unset | Set `1` / `true` / `yes` / `on` to send even when token acquisition fails |
| `WORKBUDDY_APP_PATH` | `/Applications/WorkBuddy.app` on macOS, auto-detected on Windows | WorkBuddy CN installation root, e.g. `%LOCALAPPDATA%\Programs\WorkBuddy` |
| `WORKBUDDY_TURING_SHIM_DIR` | `~/.local/share/magpie-workbuddy-turing-shim` on macOS / Linux, `%LOCALAPPDATA%\magpie-workbuddy-turing-shim` on Windows | Dedicated shim directory for setup, runtime and removal |
| `WORKBUDDY_DEVICE_TOKEN_FILE` | unset | Takes precedence over all SDK settings at runtime. External token file path for Linux `arm64` or containers (accepts bare `v3:...` or `{"token":"v3:..."}` JSON, up to 64 KiB) |
| `WORKBUDDY_WINE_BIN` | auto-detect | Custom `wine64` binary path on standalone Linux `x86_64` |
| `WORKBUDDY_TURING_SDK_DIR` | auto-detect | SDK or shim directory at runtime, taking precedence over `WORKBUDDY_SDK_PATH`. On macOS, a shim requires `cfpump.node`. A raw SDK override requires a domestic variant marker. |
| `WORKBUDDY_SDK_PATH` | unset | Unpacked Windows `turing-sdk` directory, taking precedence over the default shim |
| `WORKBUDDY_NODE_BIN` | auto-detect | Explicit Node.js binary path on macOS / Windows |
| `WORKBUDDY_APP_VERSION` | `5.13.2` | Client version passed to `sdk.configure()` |

- **Does this touch `workbuddy-ai` (international)?** No. `site.ai === true` and API-key sessions return before any device-token call, verified by unit tests.
- **Which OAuth requests get the token?** The CN gateway handles `/v2/plugin/auth/state` and `/v2/plugin/auth/token` before the account is known. Account lookup, refresh, usage, model discovery, speech and chat use the device token for personal CN accounts. Known enterprise accounts, enterprise endpoints and iOA accounts use their existing authentication. `/v2/plugin/accounts` keeps its original headers. If an eligible request has no usable device token, it stops locally by default.
- **`token-file-invalid-size`?** Check that the mounted file is regular and contains 1 to 65,536 bytes. Count the JSON envelope and whitespace in the file size.
- **Custom Windows shim directory?** Set `WORKBUDDY_TURING_SHIM_DIR` to an absolute local path and use the same setting during setup, Magpie startup and removal. Start with an empty directory. Setup refuses to overwrite unrecognized nonempty directories.
- **Windows SDK variant check failed?** Check `turing-sdk-variant.json` at the SDK root and under `build\Release`. Each file present must be valid JSON and specify `"variant": "domestic"`.
- **Remove the shim?** Run `npm run uninstall-shim` from the project directory. On Windows the PowerShell script removes only recognized shim files and the SDK junction, preserving unrelated files and WorkBuddy itself. On macOS / Linux `bash scripts/uninstall-shim.sh` removes the entire shim directory.
- **Run unit tests (no client needed):** `npm test`.
- **Run the live test?** Run `npm run test:live`. On success the JSON reports `ok`, platform, mode, token length and timings for the first fetch and cache hit. File mode also reports `fileMtimeMs`, the modification time of the file it read, in Unix milliseconds. Compare it with the producer's write time to check the mount. WorkBuddy determines token validity and OAuth session status on the server.

</details>

## Community & Acknowledgments

- Provider implementation and auth state management from [`@magpie-community/opencode-workbuddy-auth`](https://github.com/magpie-community/plugins) (MIT).
- Thanks to the [LINUX DO](https://linux.do) community for `12153` troubleshooting discussions and Linux testing feedback.

<details>
<summary>Star History</summary>

[![Star History Chart](https://api.star-history.com/svg?repos=wscffaa/magpie-workbuddy-turing&type=Date)](https://star-history.com/#wscffaa/magpie-workbuddy-turing&Date)

</details>

## License

MIT — see [LICENSE](LICENSE), [SAFETY.md](SAFETY.md), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
