# 在 Magpie 里用国区 WorkBuddy

用国区 WorkBuddy 个人账号在 Magpie 里聊天、查额度。插件会自动附上官方 SDK 签发的设备令牌，减少已登录却因缺少设备认证而发不出消息的情况。

**[快速安装](#install)** · [macOS](#macos) · [WSL2](#wsl2) · [Linux x86_64](#linux-x86_64) · [Windows x64（实验性）](#windows) · [Docker / Linux arm64](#file)

[English](README.en.md) · [掉线与错误码](#faq) · [安装助手](skills/magpie-workbuddy-turing/SKILL.md)

<a name="install"></a>

## 快速安装

先准备 Magpie、Git 和 Node.js 20+。安装脚本用 Magpie CLI 添加插件并自动自检。Windows 必须有 CLI，其他平台若找不到 CLI，可在 Magpie 的插件页手动添加克隆的目录。

### macOS

Apple 芯片和 Intel Mac 都可用。先安装国区 `WorkBuddy.app`（默认在 `/Applications`）。若缺少 Xcode 命令行工具，运行 `xcode-select --install`，等安装完成后再继续。

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

### WSL2

在 Windows 宿主机安装国区 WorkBuddy 和 `node.exe`，在 WSL2 里准备 Node.js 20+ 和 Python 3。进入 `/mnt/c` 下可写的目录，运行以下命令。脚本直接调用宿主机 SDK，无需 Wine。

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

### Linux x86_64

独立 Linux 主机通过 Wine 调用 Windows SDK。脚本会下载官方 WorkBuddy 安装包和 Windows 版 Node.js，用 `sha256sum` 校验。以下命令适用于 Ubuntu / Debian。

```bash
sudo apt-get update && sudo apt-get install -y wine64 p7zip-full curl unzip python3 coreutils
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

<a name="windows"></a>

### Windows x64（实验性）

安装国区 WorkBuddy、独立的 x64 Node.js 20+ 和 Magpie CLI。在 PowerShell 中运行以下命令。**尚未验证真实 Windows SDK 能否签发令牌。**

```powershell
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

<a name="file"></a>

### Docker / Linux arm64

需要获授权的主机持续更新 SDK 签发的令牌。将所在目录只读挂载到 Magpie，确保服务用户能进入目录、读取更新后的文件。文件可用 `v3:...` 纯文本或 `{"token":"v3:..."}` JSON，最大 64 KiB。

在 Magpie 服务环境中设置 `WORKBUDDY_DEVICE_TOKEN_FILE`，重启已运行的服务。若通过插件页添加了插件，可直接使用挂载文件。用脚本安装时，在有 Bash 和 Node.js 的运行环境中把示例路径换成实际挂载路径。

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
export WORKBUDDY_DEVICE_TOKEN_FILE=/run/secrets/workbuddy-device-token
bash install.sh
```

x86_64 容器也可按 [Linux 步骤](#linux-x86_64)安装，把 Wine 放进镜像，并用持久卷保存 SDK 桥接目录。

## 开始聊天

1. 在 Magpie 中停用已安装的 `@magpie-community/opencode-workbuddy-auth` 和 `magpie-workbuddy-plus`。在官方桌面端退出同一账号，避免多个客户端同时续期。
2. 在 Magpie 中启用 `magpie-workbuddy-turing-auth`，登录 `workbuddy`，选一个模型发一条消息。国际版 `workbuddy-ai`、API Key、已识别的企业和 iOA 账号沿用原认证方式。
3. 如需降低请求频率，在仓库目录运行 `npm run configure-magpie -- --dry-run` 预览，退出 Magpie 后运行 `npm run configure-magpie`。这会开启签到、将查额度间隔设为至少 30 分钟，并限制为两个并发会话。详见[配置示例](examples/magpie/README.zh.md)。

## FAQ

<details>
<summary>遇到 401 或 12153，需要重新登录吗？</summary>

单独出现 `401` 或 `12153` 时，稍后再试。网络错误、`429` 和 `5xx` 按临时故障处理。其他续期错误中，出现 `invalid_grant` 即表示登录失效。若提示 `revoked`，还需同时出现 HTTP `401` 或错误码 `12153` 才能判定失效。

确认失效后停止重复刷新，关闭其他客户端，通过 WorkBuddy 官方登录页重新授权该账号，再发一条消息。若官方登录仍提示撤销，请联系 WorkBuddy 支持。

</details>

<details>
<summary>已登录但聊天失败，怎么查？</summary>

- `503 turing_token_unavailable` 表示本地取不到设备令牌。插件默认停止发送受保护的请求，保留登录。检查 SDK 桥接目录或挂载权限，在 Magpie 运行环境的仓库目录执行 `npm run test:live`。文件模式下可用 `fileMtimeMs` 核对更新时间。自检通过只说明本地能取到令牌，登录有效性由 WorkBuddy 决定。
- `503 renewal_pending` 表示续期锁暂不可用，稍后重试。
- `429` / `11140` 表示限流或账号受限，等待冷却并降低频率，避免反复登录。
- `503 model_swapped` 表示返回的模型与请求不符。插件默认接受已知计费别名，实际扣费和额度以 WorkBuddy 为准。

</details>

## 隐私与许可

插件把设备令牌作为 `X-Device-Token` 发给 WorkBuddy，在内存中缓存约 4 分钟。项目不含腾讯客户端二进制文件或账号凭据。反馈问题时请勿公开令牌、Cookie、联系方式、IP 或完整日志。

基于 [@magpie-community/opencode-workbuddy-auth](https://github.com/magpie-community/plugins)（MIT）。[MIT 许可](LICENSE) · [安全与卸载](SAFETY.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [漏洞反馈](SECURITY.md) · [参与贡献](CONTRIBUTING.md)
