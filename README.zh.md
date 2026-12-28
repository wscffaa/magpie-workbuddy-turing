<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.svg" />
    <img src=".github/assets/hero-light.svg" alt="magpie-workbuddy-turing 图标与标语" width="600" />
  </picture>

  <p><strong>为 Magpie 国内版 WorkBuddy 接入本机原生 macOS 图灵盾（<code>X-Device-Token</code>）——零闭源二进制分发，国际版 <code>workbuddy-ai</code> 严格豁免。</strong></p>

  <p>
    <a href="https://github.com/wscffaa/magpie-workbuddy-turing/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/wscffaa/magpie-workbuddy-turing/ci.yml?style=flat-square&label=CI" alt="CI status" /></a>
    <a href="https://github.com/wscffaa/magpie-workbuddy-turing/releases"><img src="https://img.shields.io/github/v/release/wscffaa/magpie-workbuddy-turing?style=flat-square&color=2563eb" alt="Latest release" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/wscffaa/magpie-workbuddy-turing?style=flat-square&color=0f766e" alt="License" /></a>
    <img src="https://img.shields.io/badge/macOS-arm64%20%7C%20x86__64-111827?style=flat-square" alt="macOS supported" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square" alt="Node.js 20+" />
  </p>

  <p>
    <img src="https://img.shields.io/badge/Magpie-plugin-6d28d9?style=flat-square" alt="Magpie plugin" />
    <img src="https://img.shields.io/badge/OpenCode-compatible-0284c7?style=flat-square" alt="OpenCode compatible" />
    <img src="https://img.shields.io/badge/WorkBuddy%20CN-X--Device--Token-059669?style=flat-square" alt="WorkBuddy CN" />
    <img src="https://img.shields.io/badge/WorkBuddy%20AI-exempt%20%26%20safe-475569?style=flat-square" alt="WorkBuddy AI exempt" />
  </p>

  <p>
    <a href="#快速开始">快速开始</a> ·
    <a href="#工作原理">工作原理</a> ·
    <a href="SAFETY.md">安全边界</a> ·
    <a href="SECURITY.md">漏洞反馈</a> ·
    <a href="THIRD_PARTY_NOTICES.md">第三方声明</a> ·
    <a href="CONTRIBUTING.md">参与贡献</a>
    <br />
    <a href="README.md">English</a> | <strong>中文</strong>
  </p>
</div>

---

> [!IMPORTANT]
> **来源说明：** 基于官方 [`@magpie-community/opencode-workbuddy-auth@0.2.92`](https://github.com/magpie-community/plugins)（MIT）做最小改动，仅在 `index.mjs` 增加 **4 处出站请求钩子**。本仓库**不打包**任何腾讯闭源二进制、账号凭据或预编译 `.node` 文件，由 `scripts/setup-shim.sh` 在用户本机软链接自己的 `/Applications/WorkBuddy.app`。

## 为什么需要这个插件

普通 Node.js / Bun 进程直接调用国内版 WorkBuddy 的 `turing_sdk.node` 会超时卡死：因为 macOS 图灵盾依赖主线程 `CFRunLoop` 派发 `NSURLSession`/GCD 回调，而 libuv 事件循环默认不驱动 `CFRunLoop`。

| 特性 | 实现说明 |
|---|---|
| **国内版真机 `X-Device-Token`** | 通过 27 行 CoreFoundation `CFRunLoopRunInMode` N-API 泵（`shim/cfpump.c`）在短生命周期独立 Node 子进程中签发令牌 |
| **4 处精准钩子** | 仅作用于国内版 `workbuddy` 的 `meterAsked`（账单/签到）、`/v3/config`、`speech`、`chat`，自动移除互斥的 `X-Machine-ID` / `X-Session-ID` |
| **国际版严格豁免** | `workbuddy-ai` 与 API-Key 会话绝不注入设备令牌；非 `domestic` 变体自动 fail-closed |
| **低开销缓存与容错** | 内存缓存 4 分钟（硬上限 5 分钟）、并发单飞去重、15 秒看门狗，支持 `MAGPIE_WORKBUDDY_DEVICE_TOKEN=0` 一键关闭 |
| **零闭源二进制分发** | 仓库仅含纯 JS 与 `cfpump.c` 源码，在用户本机按 `arm64` / `x86_64` 原生编译 |

## 工作原理

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/arch-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/arch-light.svg" />
    <img src=".github/assets/arch-light.svg" alt="架构图：Magpie 插件通过独立 Node 子进程与 CFRunLoop 垫片调用本机 WorkBuddy.app 原生 SDK" width="100%" />
  </picture>
</div>

## 快速开始

**环境要求：** macOS（`arm64` 或 `x86_64`）、已安装国内版 `WorkBuddy.app`（默认 `/Applications/WorkBuddy.app`）、Node.js `>= 20`、Xcode 命令行工具（`xcode-select --install`）。

### 方式 1：克隆一键安装（推荐）

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

`install.sh` 会自动在 `~/.local/share/magpie-workbuddy-turing-shim` 编译本机垫片、软链接你的 `WorkBuddy.app` SDK、将插件挂载进 Magpie 并执行 `npm run test:live` 自检。

### 方式 2：通过 Magpie CLI 添加

```bash
magpie plugin add github:wscffaa/magpie-workbuddy-turing
git clone --depth 1 https://github.com/wscffaa/magpie-workbuddy-turing.git /tmp/wb-turing-shim
bash /tmp/wb-turing-shim/scripts/setup-shim.sh && rm -rf /tmp/wb-turing-shim
```

安装后停用原版官方插件，避免两者竞争同一个 `workbuddy` 供应方 ID：

```bash
magpie plugin off @magpie-community/opencode-workbuddy-auth
```

## Copy-to-Agent

将下面提示词直接粘贴给 Claude Code、Codex、Antigravity 或 Cursor，自动完成安装与自检：

```text
在这台 Mac 上将 wscffaa/magpie-workbuddy-turing 安装到 Magpie：
1. 检查 /Applications/WorkBuddy.app、node (>=20)、clang 与 magpie CLI 是否就绪。
2. 克隆 https://github.com/wscffaa/magpie-workbuddy-turing 到 ~/.local/share/magpie-workbuddy-turing 并运行 `bash install.sh`。
3. 停用 Magpie 中原有的 @magpie-community/opencode-workbuddy-auth 插件。
4. 汇报 `npm run test:live` 的 JSON 自检结果，不要读取或输出任何账号 Token。
```

## 防 `12153` 掉线与稳定运行建议

> [!WARNING]
> WorkBuddy 的 Refresh Token 为一次性令牌。**不要**在 Magpie 与其他客户端（例如 DeepSeek Harness）同时登录同一个国内账号，双端并发刷新会导致 `12153` 会话吊销。

- **账单刷新周期：** 建议将 Magpie 账单轮询调至 `30` 分钟。
- **多号池配置：** 推荐 `routing=rotate`、`maxSessions=3`、`maxRPM=4~6` 并开启平滑缓冲（`noQueue=false`）。
- **兼容国际版：** 国内 `workbuddy` 与国际 `workbuddy-ai` 可在同一插件内安全共存。

<details>
<summary><strong>环境变量与排障</strong></summary>

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `MAGPIE_WORKBUDDY_DEVICE_TOKEN` | 开启 | 设为 `0` / `false` / `off` 可临时关闭 `X-Device-Token` 注入 |
| `WORKBUDDY_APP_PATH` | `/Applications/WorkBuddy.app` | 自定义国内版 `WorkBuddy.app` 路径 |
| `WORKBUDDY_TURING_SHIM_DIR` | `~/.local/share/magpie-workbuddy-turing-shim` | `scripts/setup-shim.sh` 输出目录 |
| `WORKBUDDY_TURING_SDK_DIR` | 自动探测 | 显式指定 SDK 目录（默认同时兼容回退 `~/.dsh/turing-sdk-macos-shim`） |
| `WORKBUDDY_NODE_BIN` | 自动探测 | 显式指定子进程 Node.js 路径 |
| `WORKBUDDY_APP_VERSION` | `5.13.2` | 传给 `sdk.configure()` 的客户端版本号 |

**仅移除垫片：** `bash scripts/uninstall-shim.sh`（不会改动 `WorkBuddy.app`）。

**运行零硬件单测：** `npm test`。

**运行真机自检：** `npm run test:live`（仅输出令牌前缀、长度与冷/热耗时，绝不打印完整令牌）。

</details>

## 协议

MIT — 详见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
