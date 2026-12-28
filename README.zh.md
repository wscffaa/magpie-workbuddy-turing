<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.svg" />
    <img src=".github/assets/hero-light.svg" alt="magpie-workbuddy-turing 图标与标语" width="600" />
  </picture>

  <p><strong>在 Mac 上调用本地 WorkBuddy.app 自带的图灵盾模块补齐 <code>X-Device-Token</code>，解决 12 月 25 日后 Magpie 国内版频繁报 401 / 12153 掉登录的问题。</strong></p>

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
    <img src="https://img.shields.io/badge/WorkBuddy%20AI-untouched-475569?style=flat-square" alt="WorkBuddy AI untouched" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square" alt="Node.js 20+" />
  </p>

  <p>
    <a href="#12-月-25-日腾讯图灵盾风控变动分析">12.25 图灵盾分析</a> ·
    <a href="#windows-安装">Windows 安装</a> ·
    <a href="#快速安装">快速安装</a> ·
    <a href="#这个插件改了什么">改动说明</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="SAFETY.md">安全说明</a> ·
    <a href="SECURITY.md">漏洞反馈</a> ·
    <a href="THIRD_PARTY_NOTICES.md">第三方声明</a> ·
    <a href="CONTRIBUTING.md">参与贡献</a>
    <br />
    <a href="README.md">English</a> | <strong>中文</strong>
  </p>
</div>

---

## 12 月 25 日腾讯图灵盾风控变动分析

从 **2026 年 12 月 25 日**开始，很多用 Magpie 反代国内版 WorkBuddy（`workbuddy`）的账号集中出现「签到还能过，但一发聊天请求就报 `401`，紧接着几个号一起报 `12153: refresh token revoked` 掉登录」。抓包和拆开本机 `5.13.2` 客户端对比后，实际变动如下：

1. **服务端新增腾讯图灵盾（Turing Shield）`X-Device-Token` 校验：**
   国内版 `WorkBuddy.app`（`5.13.x`，接口已切到 `www.workbuddy.cn`）内置了原生模块 `native/turing-sdk/build/Release/turing_sdk.node`（内部模块名 `TuringShield`，`turing-sdk-variant.json` 标记为 `"domestic"`）。客户端在发聊天、查额度/签到、拉取 `/v3/config` 模型列表以及语音请求时，都会调用该模块生成一段 `v3:...` 开头的设备 token（约 1,170～1,220 字符，有效期约 5 分钟）放在 `X-Device-Token` 请求头里，同时不再携带旧的机器指纹头。官方 `@magpie-community/opencode-workbuddy-auth` 是纯 JS 插件，没带 `X-Device-Token`，而且多号共用同一个 `machineOf()` 生成的 `X-Machine-ID`，25 号网关收紧后就容易在对话时被拦下并连带清退会话。
2. **为什么 Mac 上直接用 Node / Bun 加载 `turing_sdk.node` 会卡死 15 秒：**
   Windows 下在普通 Node 进程里直接调原生模块就能拿到 token，但在 macOS 上脱离 Electron 直接调 `fetchDeviceToken()` 会一直等到 15 秒超时。原因是 macOS 版图灵盾底层走系统 `NSURLSession` / GCD 发请求，完成回调挂在主线程 `CFRunLoopGetMain()` 上；Electron 桌面端自己有主线程运行循环，而普通 Node.js 或 Magpie 自带的 Bun（基于 `libuv` `kqueue`）默认不会去推 `CFRunLoop`，回调永远执行不到。
3. **光补设备头还不够——另外两个常见掉号原因：**
   - **一次性 Refresh Token 被多处同时刷新：** WorkBuddy 的 refresh token 用一次就作废。如果同一个国内号同时登在 Magpie 和官方桌面端、DeepSeek Harness（DSH），或者同时开着共用 `plugin-auth.json` 的旧版签到插件（例如发 `WorkBuddy/5.9.3` 旧 UA 的 `WorkBuddy Plus`），两边一并发刷新就会触发 `12153` 整条登录作废。
   - **同 IP 高频扫额度与单号请求过密：** 默认每 3 分钟把所有账号的 `/billing/meter` 扫一遍，加上单号不限速连续请求（超过 20 次/分钟），很容易触发限流；刚掉线就批量秒重登还可能从 `401` 升级成 `11140` 冻结积分。

<details>
<summary><strong>排查时顺手试过、确认走不通的 3 条路</strong></summary>

- **免费个人号去网页后台建 `ck_` / `pt_` API Key：** `www.workbuddy.cn/profile/keys` 只对付费和企业套餐开放，免费个人号创建不了。
- **开着官方桌面端登同一个号“保活”：** 实测不仅保不住，反而因为两边抢刷一次性 refresh token，两边一起掉得更快。
- **直接照搬 Windows 版脚本：** 没处理 macOS 主线程 `CFRunLoop` 循环，搬到 Mac 上跑会一直超时。

</details>

---

<table>
  <tr>
    <td width="58%">
      <img src=".github/assets/showcase-magpie-ui.png" alt="Magpie 插件页面状态与 4 个国内号连续 19 小时实测" width="100%" />
    </td>
    <td width="42%">
      <h3>本机实测效果（macOS arm64）</h3>
      <p>安装时在本机用 <code>clang</code> 编译一小段 CoreFoundation <code>CFRunLoopRunInMode</code> 循环代码，通过软链接直接调用你电脑上装好的 <code>WorkBuddy.app</code> 自带 SDK，仓库里不打包任何客户端二进制文件。</p>
      <p><strong>DSH 接 Magpie 连续跑 19 小时（4 个国内号）：</strong>累计跑完 <strong>10.18 亿（1.02B）Tokens</strong>（缓存命中率 98.5%），<strong>3,314 / 3,334 次 <code>HTTP 200</code></strong>，<strong>0 次</strong> <code>401</code> / <code>12153</code> 掉登录；4 个号的 500 基础积分跑完后自动续扣额外积分，凌晨自动签到（+100 分/号）也正常到账。</p>
    </td>
  </tr>
</table>

> [!IMPORTANT]
> 本项目基于官方 [`@magpie-community/opencode-workbuddy-auth@0.2.92`](https://github.com/magpie-community/plugins)（MIT）修改，只在 `index.mjs` 里加了 4 处国内请求头注入调用。本仓库**不包含**任何腾讯客户端 `.node` 文件或账号数据。

## 这个插件改了什么

| 改动点 | 具体做法 |
|---|---|
| **跑通 Mac 原生图灵盾模块** | 用 `shim/cfpump.c` 推动 macOS `CFRunLoopRunInMode`，放在短生命周期独立 Node 子进程里调本地 `WorkBuddy.app` SDK，首次约 0.3 秒拿到 `X-Device-Token` |
| **只改国内版 4 处请求** | 只在 `workbuddy` 国内版的查额度/签到（`meterAsked`）、`/v3/config`、语音（`speech`）和聊天（`chat`）请求里补上 `X-Device-Token`，并去掉冲突的 `X-Machine-ID` / `X-Session-ID` |
| **国际版保持原样** | 国际版 `workbuddy-ai` 和 API Key 模式直接跳过这段逻辑；如果检测到 SDK 不是 `domestic` 国内版也会直接停用，两边能在同一个插件里一起用 |
| **内存缓存 4 分钟** | 拿到的设备 token 只在内存里缓存 4 分钟（最多不超过 5 分钟，不写硬盘，并发请求只取一次），子进程带 15 秒超时保护 |
| **跟进官方 `0.2.92`** | 已同步官方 `0.2.92` 对复杂工具参数 `$ref` 递归展开的限流修复，避免畸形工具定义卡住插件进程 |
| **不分发闭源二进制** | 仓库只放 JS 和 C 源码（CI 检查拦截 `.node` 文件入库），在用户自己的 Mac 上按 `arm64` 或 `x86_64` 现场编译 |

## 工作原理

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/arch-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/arch-light.svg" />
    <img src=".github/assets/arch-light.svg" alt="调用流程：Magpie 插件通过独立 Node 子进程与 CFRunLoop 桥接层调用本机 WorkBuddy.app 原生 SDK" width="100%" />
  </picture>
</div>

## Windows 安装

安装 Windows 版 Magpie，完整解压仓库并保留目录，然后双击 `install.cmd`。脚本通过 `magpie.com` 将当前目录注册为本地插件，并选择国内版的 **WorkBuddy account (browser)** 登录方式。请先阅读 Magpie 的账号风险提示。取消登录会保留插件，之后可以在供应商页登录。

Windows 使用仓库原有的 `opencode.mjs` 和 `index.mjs`。国内版为 `workbuddy`，国际版为 `workbuddy-ai`，模型、聊天、余额和签到都由原插件处理。若已安装同名供应商的社区插件，请在 Magpie 的插件页确认由哪一个提供服务。安装脚本不会停用其他插件。

在 PowerShell 里可以查看额度或测试国内版模型。下面以 DeepSeek 为例，请换成当前账号可用的模型。测试会发送真实请求，可能消耗积分。

```powershell
magpie.com quota workbuddy
magpie.com provider test workbuddy deepseek-v4.1-flash
```

Windows 安装不编译 macOS 的 CoreFoundation 模块，也不附带腾讯客户端二进制文件。上面的 macOS 图灵盾测试结果不代表 Windows 上的设备验证效果。

## 快速安装

**前置条件：** macOS（`arm64` 或 `x86_64`），电脑上已安装国内版 `WorkBuddy.app`（默认路径 `/Applications/WorkBuddy.app`），Node.js `>= 20`，以及 Xcode 命令行工具（没装过可跑 `xcode-select --install`）。

### 方式 1：克隆后一键安装（推荐）

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

`install.sh` 会在 `~/.local/share/magpie-workbuddy-turing-shim` 编译好本地桥接模块、软链接本机 `WorkBuddy.app` 的 SDK、把插件挂进 Magpie，并跑一遍 `npm run test:live` 检查能不能正常拿到 `v3:...` 设备 token。

### 方式 2：用 Magpie CLI 安装

```bash
magpie plugin add github:wscffaa/magpie-workbuddy-turing
git clone --depth 1 https://github.com/wscffaa/magpie-workbuddy-turing.git /tmp/wb-turing-shim
bash /tmp/wb-turing-shim/scripts/setup-shim.sh && rm -rf /tmp/wb-turing-shim
```

装好后记得把官方原版插件关掉，免得两个插件抢同一个 `workbuddy` ID：

```bash
magpie plugin off @magpie-community/opencode-workbuddy-auth
```

## Copy-to-Agent

如果平时用 Claude Code、Codex、Antigravity 或 Cursor，直接把下面这段话发给它就能自动装好并跑完检查：

```text
在这台 Mac 上把 wscffaa/magpie-workbuddy-turing 装到 Magpie：
1. 检查 /Applications/WorkBuddy.app、node (>=20)、clang 和 magpie CLI 是否可用。
2. 克隆 https://github.com/wscffaa/magpie-workbuddy-turing 到 ~/.local/share/magpie-workbuddy-turing 并执行 `bash install.sh`。
3. 在 Magpie 里停用官方原版 @magpie-community/opencode-workbuddy-auth 插件。
4. 贴出 `npm run test:live` 的 JSON 检查结果，不要读取或打印任何账号登录 token。
```

## 日常防掉线设置建议

> [!WARNING]
> 同一个国内版账号**只留在 Magpie 一处登录**。不要跟官方 `WorkBuddy.app`、DeepSeek Harness 或 `magpie-workbuddy-plus` 国内任务同时挂着同一个号，否则两边抢刷一次性 refresh token 还是会报 `12153` 掉线。

- **调低查额度频率：** 在 Magpie 设置里把账单刷新间隔改成 `30` 分钟（`trayUsageEvery=30`），别每 3 分钟扫一轮全部账号。
- **多号轮流用并限速：** 多账号建议设 `routing=rotate`、`maxSessions=3`、`maxRPM=4~6`（打开排队缓冲 `noQueue=false`），路由组保持 `stays=auto`，既能分摊请求又能保住会话里的 KV Cache 缓存折扣。
- **先摘掉已过期的旧号：** 暂时没重新登录的过期号，用 `magpie provider pool workbuddy --accounts <在线账号>` 先从号池里摘出来，省得请求撞上去一直报 `401`。

## FAQ

<details>
<summary><strong>环境变量、临时关闭与卸载方法</strong></summary>

| 环境变量 | 默认值 | 用途 |
|---|---|---|
| `MAGPIE_WORKBUDDY_DEVICE_TOKEN` | 开启 | 设为 `0` / `false` / `off` 可临时关闭 `X-Device-Token` 注入 |
| `WORKBUDDY_APP_PATH` | `/Applications/WorkBuddy.app` | 指定其他位置的国内版 `WorkBuddy.app` |
| `WORKBUDDY_TURING_SHIM_DIR` | `~/.local/share/magpie-workbuddy-turing-shim` | `scripts/setup-shim.sh` 的编译输出目录 |
| `WORKBUDDY_TURING_SDK_DIR` | 自动查找 | 手动指定 SDK 目录（找不到默认目录时也会兼容查找 `~/.dsh/turing-sdk-macos-shim`） |
| `WORKBUDDY_NODE_BIN` | 自动查找 | 手动指定子进程使用的 Node.js 可执行文件 |
| `WORKBUDDY_APP_VERSION` | `5.13.2` | 传给 `sdk.configure()` 的客户端版本号 |

- **会影响国际版 `workbuddy-ai` 吗？** 不会。`site.ai === true` 和 API Key 模式不会进入设备头逻辑，单测里专门校验了请求头不会被改动。
- **卸载本地编译文件：** 运行 `bash scripts/uninstall-shim.sh`（不会动你的 `WorkBuddy.app`）。
- **跑单元测试（无需安装客户端）：** `npm test`。
- **跑本机取 token 测试：** `npm run test:live`（只输出 token 前缀、长度和耗时，不会打印完整 token）。

</details>

## 社区与致谢

- 供应商主逻辑与登录状态管理来自 [`@magpie-community/opencode-workbuddy-auth`](https://github.com/magpie-community/plugins)（MIT）。
- 感谢 [LINUX DO](https://linux.do) 社区佬友们关于 `12153` 掉线原因的讨论与测试反馈。

<details>
<summary>Star History</summary>

[![Star History Chart](https://api.star-history.com/svg?repos=wscffaa/magpie-workbuddy-turing&type=Date)](https://star-history.com/#wscffaa/magpie-workbuddy-turing&Date)

</details>

## 协议

MIT — 详见 [LICENSE](LICENSE)、[SAFETY.md](SAFETY.md) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
