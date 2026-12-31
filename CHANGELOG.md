# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow `<upstream>-turing.<patch>`.

## [0.2.92-turing.6] - 2026-12-31

### Fixed

- Normalize the six verified WorkBuddy CN billing IDs for DeepSeek V4.1 Flash, GLM-5.3 Flash and Hy4.1 Flash by default. Re-enabling the option clears a matching cached block on the next request.
- 国内版默认统一 DeepSeek V4.1 Flash、GLM-5.3 Flash 和 Hy4.1 Flash 的六条已验证计费 ID。重新开启选项后，下次请求可立即解除对应的拦截缓存。

### Documentation

- Document persistent Docker deployments with a rotating read-only token mount or a derived Wine image.
- 补充 Docker 持久化部署说明，支持只读挂载轮换令牌或使用包含 Wine 的派生镜像。

## [0.2.92-turing.5] - 2026-12-30

### Added

- Ship sanitized Magpie tuning examples and `npm run configure-magpie` with dry-run preview, single/pool profiles, and private backups outside the Magpie directory.
- 提供脱敏的 Magpie 配置示例及 `npm run configure-magpie`，支持预览、单号或账号池档位，并在 Magpie 目录外保存私有备份。

### Fixed

- Stop guarded domestic OAuth requests before sending when a device token is unavailable. Chat and speech return `503 turing_token_unavailable` and keep the OAuth sign-in.
- 设备令牌不可用时，在发送前拦截受保护的国内 OAuth 请求。聊天和语音返回 `503 turing_token_unavailable`，保留 OAuth 登录。
- Copy the verified macOS SDK into the local shim so it keeps working after the desktop app is removed. Canonicalize installer test checkout paths for macOS `/tmp`.
- 将校验过的 macOS SDK 复制到本地桥接目录，移除桌面端后仍可使用。规范化安装测试的检出路径以兼容 macOS 的 `/tmp`。

## [0.2.92-turing.4] - 2026-12-29

### Added

- Cross-host installation and troubleshooting skill for Magpie, with a Claude Code marketplace manifest and CI checks for the skill, plugin and npm archive.

### Fixed

- Attach the SDK-issued device token on WorkBuddy CN OAuth sign-in and refresh requests to the domestic gateway. Credit to @flyfeel for [PR #14](https://github.com/wscffaa/magpie-workbuddy-turing/pull/14).
- Accept device-token files up to 64 KiB. Bound reads and worker output, and let a cancelled request leave the shared token acquisition.

## [0.2.92-turing.3] - 2026-12-28

### Added

- Experimental native Windows x64 support for WorkBuddy CN (`#10`), including local client version detection (`app.asar` / unpacked metadata), SDK path overrides, directory junction setup, and an optional Win32 message pump (`shim/winpump.c`).
- PowerShell installation (`install.ps1`) and cleanup (`scripts/uninstall-shim.ps1`) of recognized shim files and the SDK junction; `npm run setup-shim` and `npm run uninstall-shim` select the platform scripts automatically, plus `windows-latest` CI verification.
- Isolated Windows unit and PowerShell integration tests (`39` tests total).

### Fixed

- Feature-detected `magpie plugin add --yes` in `install.sh` (`#6`, fixing `#5`) and `install.ps1` so older Magpie CLI builds (`<= 0.1.6651`) fall back cleanly without usage errors.
- Canonicalized Windows 8.3 short paths (`fs.realpathSync.native`) in `shim/sdk.cjs` so NTFS junction targets and direct SDK paths match consistently on Windows accounts with `>8`-character usernames.

### Changed

- Native Windows setup and runtime reject invalid, conflicting, or non-domestic SDK variant metadata at both the SDK root and `build/Release`.
- Limit the live test JSON summary (`npm run test:live`) to `ok`, `platform`, `mode`, `tokenLen`, `coldMs`, and `warmMs`.

## [0.2.92-turing.2] - 2026-12-28

### Added

- **Linux `x86_64` standalone, WSL2, and external token-file support** (verified end-to-end on Ubuntu 24.04 `x86_64`):
  - Standalone headless Linux `x86_64` mode in `scripts/setup-shim.sh`: queries Tencent's official `win32-x64-user` update feed (`copilot.tencent.com/v2/update`), verifies SHA-256 of the official installer, extracts only `native/turing-sdk` (~2 MB) via `7z` and removes the installer archive immediately, verifies official Node.js `v22.21.1` `win-x64` (`node.exe`) against `SHASUMS256.txt`, and mints genuine `v3:...` `X-Device-Token` headers via headless `wine64` + ephemeral `TURING_OUT_FILE` IPC (avoiding Wine `uv_pipe_open` `EBADF` without keeping tokens on disk).
  - WSL2 Windows-host bridge (`mode: "wsl"`): automatically reuses Windows `WorkBuddy` and `node.exe` across `/mnt/c` without Wine or extra downloads when available.
  - External token file reader (`WORKBUDDY_DEVICE_TOKEN_FILE`, supporting bare `v3:...` text and `{"token":"v3:..."}` JSON) for `linux-arm64` or container volume mounts, plus native Windows `WorkBuddy` path discovery.
- **Strict served-model guard (`servedGuard`)**:
  - Verifies the upstream response model on every chat, Messages, and Responses stream before relaying chunks to Magpie; by default (`allow_free_alias` off), any reply whose served model differs from the requested model is cancelled immediately and answered with `503 model_swapped` (`X-Magpie-Sign-In: kept`) so Magpie fails over to the next account or pool without polluting the session.
  - Optional provider toggle (`allow_free_alias`) normalizes WorkBuddy's `hy4.1-flash-free` free-billing suffix back to `hy4.1-flash` while still rejecting any cross-model mismatch.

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
