# WorkBuddy Code 国内版 · Magpie for Windows

双击 **安装并登录.cmd**，在腾讯页面完成登录，然后在 Magpie 里选 `workbuddy-win/auto`。已有有效的 CodeBuddy 国内版登录时，腾讯 SDK 可能直接连接当前账号。

## 第一次使用

1. 准备 Windows 版 Magpie 和带 npm 的 Node.js 20 或更新版本。安装版 Magpie 提供的 `magpie.com` 需要在 PATH 或默认安装目录中。
2. 如果拿到的是 ZIP，先把整个文件夹解压到你打算长期保留的位置。不要直接在压缩包窗口里运行。
3. 双击 **安装并登录.cmd**。脚本检查依赖，缺少时按锁文件从 npm 安装，再将当前目录注册到 Magpie。等待浏览器登录完成后再关闭命令窗口。
4. 在 Magpie 的供应商列表找到 **WorkBuddy Code 国内版（Windows）**。可以用自动选择，也可以刷新模型列表后指定模型。账户行的刷新按钮会更新积分余额。

以后从这个供应商的 **腾讯账号登录（浏览器）** 入口即可重新连接。无需复制 API Key、Cookie 或令牌。登录地址中包含本次授权信息，不要转发。

## 余额和额度

如果安装的是只保存连接标记的早期版本，更新后在 Magpie 点一次 **重新登录**，即可为当前账号补上账单授权。登录回调通过 Windows DPAPI 按当前 Windows 用户加密授权，Magpie 保存密文。切换 CodeBuddy 账号后也需要重新登录，确保账单和聊天属于同一个账号。

余额采用原项目的账单接口，刷新时不调用 SDK、不重新登录、不发起模型请求。读到积分分组时，卡片分别显示基础、额外和总额度，预付余额单独列出。缺少分组时使用套餐明细，企业账号没有个人额度时再查企业额度。余额和明细读取失败会在卡片上提示，聊天连接保持不变。

## 能力和限制

- 使用腾讯[官方 Agent SDK](https://www.codebuddy.cn/docs/cli/sdk)和随包提供的 CLI。使用的是 WorkBuddy Code 国内版账号，实际模型、套餐和用量以腾讯为准。插件只跟随一个本机登录。
- 支持文本对话、流式输出和客户端函数调用。每次把历史消息作为一次请求交给 SDK。工具请求交回原客户端，插件拒绝在本机代为执行。暂不处理图片、文件、语音或签到。
- 使用独立的 `workbuddy-win`，保留原有 `workbuddy` 和 `workbuddy-ai`。此入口不加载项目的 macOS 桥接模块，不生成或注入设备凭证。
- SDK 负责自己的登录缓存。关闭或移除 Magpie 里的连接不会清除腾讯 CLI 的登录缓存。切换账号请先在 CodeBuddy CLI 中退出原账号。
- 每次请求会启动 SDK 子进程，首个回复可能要等几秒。对话和工具定义会发给腾讯，请自行确认可以共享的内容。

## 自检和移除

在本文件夹打开 PowerShell，执行 `npm.cmd test` 可运行离线测试。已登录后可用 `magpie.com provider test workbuddy-win` 发送真实测试请求，可能消耗账号额度。

如果登录失败，先确认浏览器能打开腾讯登录页，再检查 `node.exe --version` 和 `magpie.com version`。遇到 `401` 请重新登录。安装后若挪动了文件夹，请在 Magpie 的插件页移除旧路径，再从新位置运行脚本。

要移除插件，在 Magpie 里退出 `workbuddy-win` 并从插件页移除对应的本地文件夹。也可以在本文件夹执行以下 PowerShell 命令。

```powershell
magpie.com plugin logout workbuddy-win
magpie.com plugin rm "$PWD"
```

源项目为 [magpie-workbuddy-turing](https://github.com/wscffaa/magpie-workbuddy-turing)。Windows 入口遵循 MIT 许可，依赖由 npm 按各自的许可安装。
