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
    <a href="https://linux.do"><img src="https://img.shields.io/badge/Community-LINUX%20DO-0f172a?style=flat-square" alt="LINUX DO Community" /></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Magpie-plugin-6d28d9?style=flat-square" alt="Magpie plugin" />
    <img src="https://img.shields.io/badge/OpenCode-compatible-0284c7?style=flat-square" alt="OpenCode compatible" />
    <img src="https://img.shields.io/badge/WorkBuddy%20CN-X--Device--Token-059669?style=flat-square" alt="WorkBuddy CN" />
    <img src="https://img.shields.io/badge/WorkBuddy%20AI-exempt%20%26%20safe-475569?style=flat-square" alt="WorkBuddy AI exempt" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square" alt="Node.js 20+" />
  </p>

  <p>
    <a href="#快速开始">快速开始</a> ·
    <a href="#根因溯源">根因溯源</a> ·
    <a href="#工作原理">工作原理</a> ·
    <a href="#faq">FAQ</a> ·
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

<table>
  <tr>
    <td width="58%">
      <img src=".github/assets/showcase-magpie-ui.png" alt="Magpie 插件挂载状态与 macOS 真机图灵盾自检实测" width="100%" />
    </td>
    <td width="42%">
      <h3>一条命令接通 Mac 本地客户端模块</h3>
      <p>在本机编译一小段 CoreFoundation <code>CFRunLoopRunInMode</code> 循环代码，并通过软链接直接复用你电脑上已安装的 <code>WorkBuddy.app</code> 原生 SDK，仓库不分发任何闭源二进制。</p>
      <p><strong>macOS arm64 连续 19 小时 DSH 高负载实测（4 个国内号）：</strong>累计跑完 <strong>10.18 亿（1.02B）Tokens</strong>（KV Cache 命中率 98.5%）、<strong>3,314 / 3,334 次 <code>HTTP 200</code></strong>（<strong>0 次</strong> <code>401</code>/<code>12153</code> 掉登录），4 个号 500 基础积分全部跑满自动续扣额外积分，跨夜自动签到（+100 分/号）全部正常到账。</p>
    </td>
  </tr>
</table>

## 根因溯源

近期国内版 WorkBuddy（`workbuddy`）出现「能签到但一对话就 `401` 掉登录」或「多号同时报 `12153: refresh token revoked`」，经日志比对与代码验证主要由**三处独立机制叠加**造成：

1. **缺少客户端原生 `X-Device-Token` 且纯 Node/Bun 调用会卡死：** 国内版 `5.13.x` 客户端在 `chat`、`billing`、`/v3/config`、`speech` 请求中均附带内置 `turing_sdk.node` 签发的 `v3:...` 图灵盾令牌。但在脱离 Electron 的普通 Node.js / Bun 进程中直接加载 `turing_sdk.node` 会 15 秒超时——因为 macOS 图灵盾把 `NSURLSession`/GCD 完成回调派发在主线程 `CFRunLoop` 上，而 `libuv` 默认不驱动 `CFRunLoop`。
2. **一次性 Refresh Token 多端并发重放（最隐蔽的掉线触发器）：** WorkBuddy 的 Refresh Token 为一次性消费令牌。同一国内账号若同时在两处持有登录（例如 Magpie + 官方 `WorkBuddy.app`、Magpie + DeepSeek Harness，或 `5.13.2` 主插件 + 共用同一份 `plugin-auth.json` 的 `5.9.3` 辅助签到插件），双端并发刷新会直接触发 `12153` 整条会话吊销。
3. **高频轮询账单与单号突发超速：** 同一 IP 每 3 分钟连扫多号 `/billing/meter`（`160 次/小时`），或用 `pace-drain` 无限速将单号打到 `20+ RPM`，会显著放大限流与连带掉线概率。

<details>
<summary><strong>实测已排除的 3 条弯路</strong></summary>

- **在后台创建 `ck_` / `pt_` API Key：** 仅面向付费/企业套餐开放，免费个人号在 `www.workbuddy.cn/profile/keys` 无法创建。
- **开着官方桌面端同号共登“保活”：** 反而会触发一次性 Refresh Token 重放检测，导致双端更快同时掉线。
- **直接套用 Windows 版设备头方案：** 未处理 macOS `CFRunLoopGetMain()` 泵送，在 macOS 下会稳定卡死超时。

</details>

## 核心特性

| 特性 | 实现说明 |
|---|---|
| **国内版真机 `X-Device-Token`** | 通过 `shim/cfpump.c` 驱动 macOS `CFRunLoopRunInMode` 事件循环，在短生命周期独立 Node 子进程中签发令牌 |
| **4 处精准钩子** | 仅作用于国内版 `workbuddy` 的 `meterAsked`（账单/签到）、`/v3/config`、`speech`、`chat`，自动移除互斥的 `X-Machine-ID` / `X-Session-ID` |
| **国际版严格豁免** | `workbuddy-ai` 与 API-Key 会话绝不注入设备令牌；非 `domestic` 变体自动 fail-closed |
| **低开销缓存与容错** | 内存缓存 4 分钟（硬上限 5 分钟）、并发单飞去重、15 秒看门狗，支持 `MAGPIE_WORKBUDDY_DEVICE_TOKEN=0` 一键关闭 |
| **同步上游 `0.2.92`** | 已合入 `objectRoot` / `foldRoom` / `folding` / `foldFields` 多重 `$ref` 边界保护（7 层组合 Schema 实测 ~2 ms 收敛） |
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
> WorkBuddy 的 Refresh Token 为一次性令牌。**不要**在 Magpie 与其他客户端（例如官方 `WorkBuddy.app`、DeepSeek Harness 或 `magpie-workbuddy-plus` 国内任务）同时登录同一个国内账号，双端并发刷新会导致 `12153` 会话吊销。

- **账单刷新周期：** 建议将 Magpie 账单轮询调至 `30` 分钟（`trayUsageEvery=30`）。
- **多号池配置：** 推荐 `routing=rotate`、`maxSessions=3`、`maxRPM=4~6` 并开启平滑缓冲（`noQueue=false`），路由组保持 `stays=auto` 以保留约 97% KV Cache 积分折扣。
- **隔离已过期冷备号：** 通过 `magpie provider pool workbuddy --accounts <在线健康号>` 将暂未补登的冷备号移出活跃轮换，消除本地 `401` 空转。

## FAQ

<details>
<summary><strong>环境变量、一键回退与常见排障</strong></summary>

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `MAGPIE_WORKBUDDY_DEVICE_TOKEN` | 开启 | 设为 `0` / `false` / `off` 可临时关闭 `X-Device-Token` 注入 |
| `WORKBUDDY_APP_PATH` | `/Applications/WorkBuddy.app` | 自定义国内版 `WorkBuddy.app` 路径 |
| `WORKBUDDY_TURING_SHIM_DIR` | `~/.local/share/magpie-workbuddy-turing-shim` | `scripts/setup-shim.sh` 输出目录 |
| `WORKBUDDY_TURING_SDK_DIR` | 自动探测 | 显式指定 SDK 目录（默认同时兼容回退 `~/.dsh/turing-sdk-macos-shim`） |
| `WORKBUDDY_NODE_BIN` | 自动探测 | 显式指定子进程 Node.js 路径 |
| `WORKBUDDY_APP_VERSION` | `5.13.2` | 传给 `sdk.configure()` 的客户端版本号 |

- **会影响国际版 `workbuddy-ai` 吗？** 不会。`site.ai === true` 与 API-Key 会话在入口处直接旁路，单测强制校验请求头零改动。
- **仅移除垫片：** `bash scripts/uninstall-shim.sh`（不会改动 `WorkBuddy.app`）。
- **运行零硬件单测：** `npm test`。
- **运行真机自检：** `npm run test:live`（仅输出令牌前缀、长度与冷/热耗时，绝不打印完整令牌）。

</details>

## 社区与致谢

- 上游供应商架构与鉴权状态机来自 [`@magpie-community/opencode-workbuddy-auth`](https://github.com/magpie-community/plugins)（MIT）。
- 感谢 [LINUX DO](https://linux.do) 社区佬友们的 `12153` 排障讨论与实测反馈。

<details>
<summary>Star History</summary>

[![Star History Chart](https://api.star-history.com/svg?repos=wscffaa/magpie-workbuddy-turing&type=Date)](https://star-history.com/#wscffaa/magpie-workbuddy-turing&Date)

</details>

## 协议

MIT — 详见 [LICENSE](LICENSE)、[SAFETY.md](SAFETY.md) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
