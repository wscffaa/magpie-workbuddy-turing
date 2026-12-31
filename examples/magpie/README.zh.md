# Magpie 的 WorkBuddy 配置示例

[English](README.md) | [简体中文](README.zh.md)

这些示例适用于 `0.2.92-turing.6`。在插件检出目录预览改动，退出 Magpie 后应用。

```sh
npm run configure-magpie -- --dry-run
npm run configure-magpie
```

`auto` 在有零个或一个国内账号时选单号档，有两个或更多时选账号池档。也可指定 `--profile single` 或 `--profile pool`。单号档适合一到两个账号保守起步。账号池示例适合三个及以上账号，可选配国际版回退。SDK 安装步骤见[快速开始](../../README.zh.md#快速安装)。

| 示例 | 参数 |
| --- | --- |
| [基础设置](settings.workbuddy.json) | `trayUsageEvery` 是查额度间隔，单位为分钟。`workbuddyCheckin` 开启 WorkBuddy 签到。`pluginCheckins` 按提供商控制签到，示例也开启了 `workbuddy-ai` 签到。 |
| [单号档](providers.single-account.json) | `id` 选中国内版。`routing: "order"` 按账号优先级路由。`maxSessions: 2` 限制并发会话数，`maxRPM: 4` 限制每分钟请求数。`models` 列出要提供的模型 ID。 |
| [账号池档](providers.multi-account-pool.json) | 国内版限制两个会话、每分钟五次请求。可选的 `workbuddy-ai` 轮换账号，限制三个会话、每分钟六次请求。`groups` 定义 `workbuddy-flash` 路由组，`members` 按顺序先试国内版 DeepSeek，再试国际版。 |

国内版按顺序路由会优先使用当前账号，让重复提示词复用 KV 缓存。稳定重复的负载下，命中率可接近 97%，具体收益取决于请求。轮询会把突发请求分给同一 IP 下的多个账号，也会分散已预热的缓存。顺序路由可在账号遇到 `429` 并冷却时，转到下一个可用成员。

把 JSON 示例作为补丁，按 `id` 合并提供商和路由组。配置命令只调整国内版提供商和签到，可按需手动合并国际版与回退组。配置命令会保留已有的模型列表，并按预设移除 `hy4.1-flash`。如果路由需要该模型，可在应用配置后加回。国内版默认接受该模型返回的 `hy4.1-flash-free`，仍会拦截其他模型的回复。

重启 Magpie 前，在该实例中停用 `@magpie-community/opencode-workbuddy-auth` 和 `magpie-workbuddy-plus`。前者会重复注册提供商，后者可能在后台刷新同一 OAuth 登录。在 `WorkBuddy.app` 内退出 Magpie 正在使用的账号，避免两个客户端同时消耗一次性刷新令牌。

配置命令让 `settings.json.bak`、`providers.json.bak` 和应用后的配置保持一致。改动前的副本可能包含私有设置，请妥善保管 shim 的 `backups/` 目录中的带时间戳备份。可通过 `--magpie-dir <path>` 选择其他实例，也可用 `--shim-dir <path>` 指定备份位置。`--no-cli` 只从 `plugins.json` 检查插件状态。预览模式不会调用 CLI。
