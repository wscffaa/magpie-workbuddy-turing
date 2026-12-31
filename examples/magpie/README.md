# WorkBuddy settings for Magpie

[English](README.md) | [简体中文](README.zh.md)

These examples apply to `0.2.92-turing.6`. From the provider checkout, preview the plan, quit Magpie, then apply it.

```sh
npm run configure-magpie -- --dry-run
npm run configure-magpie
```

`auto` uses the single profile for zero or one domestic account and the pool profile for two or more. Override it with `--profile single` or `--profile pool`. The single profile is a conservative starting point for one or two accounts. The pool example is for three or more accounts and includes an optional international fallback. See the [provider quick start](../../README.en.md#quick-start) for shim installation.

| Example | Values |
| --- | --- |
| [Settings](settings.workbuddy.json) | `trayUsageEvery` sets the usage poll interval in minutes. `workbuddyCheckin` enables WorkBuddy check-in. `pluginCheckins` sets it per provider, with `workbuddy-ai` enabled in this example. |
| [Single account](providers.single-account.json) | `id` selects the domestic provider. `routing: "order"` uses accounts in priority order. `maxSessions: 2` caps concurrent sessions and `maxRPM: 4` caps requests per minute. `models` lists the model IDs to offer. |
| [Multi-account pool](providers.multi-account-pool.json) | The domestic provider uses two sessions and five requests per minute. The optional `workbuddy-ai` provider rotates accounts with three sessions and six requests per minute. `groups` defines the `workbuddy-flash` group. Its ordered `members` list tries the domestic DeepSeek endpoint before the international one. |

Ordered domestic routing keeps requests on the active account, where repeated prompts can retain their KV cache. Cache hits can approach 97% for a stable repeated workload. Actual savings depend on traffic. Rotation spreads bursts across accounts on the same IP and can split a warm cache. With ordered routing, Magpie can pick the next eligible member while a throttled account is on `429` cooldown.

Use these JSON files as patches to your own settings. Match providers and groups by `id`. The configure command adjusts the domestic provider and check-in only. Enable the optional international settings and group manually if you want them. The configure command retains custom model lists with the preset's `hy4.1-flash` exclusion. If your routing uses that model, add it back after applying the preset. The default CN guard accepts `hy4.1-flash-free` for it and still rejects cross-model replies.

Before restarting Magpie, turn off `@magpie-community/opencode-workbuddy-auth` and `magpie-workbuddy-plus` in that instance. The former duplicates the provider. The latter can renew the same OAuth sign-in in the background. Sign out inside `WorkBuddy.app` for accounts you use in Magpie so two clients cannot spend the same single-use refresh token.

The command keeps `settings.json.bak` and `providers.json.bak` in sync with the applied files. Pre-change copies can contain private settings. Keep the timestamped copies in the shim's `backups/` directory private. To target another instance, pass `--magpie-dir <path>` and, if needed, `--shim-dir <path>` for backups. `--no-cli` checks plugin status from `plugins.json` alone. Dry run never invokes the CLI.
