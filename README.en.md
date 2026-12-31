# Use WorkBuddy CN in Magpie

Chat and check your quota in Magpie with a personal WorkBuddy CN account. The plugin automatically adds a device token from the official SDK, so a missing token is less likely to block messages after you sign in.

**[Quick start](#install)** · [macOS](#macos) · [WSL2](#wsl2) · [Linux x86_64](#linux-x86_64) · [Windows x64 (experimental)](#windows) · [Docker / Linux arm64](#file)

[简体中文](README.md) · [Sign-in and error codes](#faq) · [Installation skill](skills/magpie-workbuddy-turing/SKILL.md)

<a name="install"></a>

## Quick start

Start with Magpie, Git and Node.js 20+. The installer uses the Magpie CLI to add the plugin and runs a self-test. Windows requires the CLI. On other platforms, if the installer cannot find it, add the cloned directory from Magpie’s Plugins page.

### macOS

On Apple silicon or Intel, install WorkBuddy CN (`/Applications/WorkBuddy.app` by default). If you need Xcode Command Line Tools, run `xcode-select --install` and wait for it to finish.

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

### WSL2

Install WorkBuddy CN and `node.exe` on Windows, plus Node.js 20+ and Python 3 inside WSL2. Run these commands from a writable directory under `/mnt/c`. WSL2 uses the Windows SDK directly without Wine.

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

### Linux x86_64

Standalone Linux runs the Windows SDK through Wine. The installer downloads the official WorkBuddy and Windows Node.js packages and verifies both with `sha256sum`. On Ubuntu or Debian, run the following commands.

```bash
sudo apt-get update && sudo apt-get install -y wine64 p7zip-full curl unzip python3 coreutils
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
bash install.sh
```

<a name="windows"></a>

### Windows x64 (experimental)

Install WorkBuddy CN, standalone x64 Node.js 20+ and the Magpie CLI. Run these commands in PowerShell. **Token generation with the real Windows SDK remains unverified.**

```powershell
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

<a name="file"></a>

### Docker / Linux arm64

An authorized host must keep the SDK-issued token file up to date. Mount its directory read-only so Magpie can see file replacements. Give the service user permission to traverse the directory and read each new file. Use plain `v3:...` text or `{"token":"v3:..."}` JSON, up to 64 KiB.

Set `WORKBUDDY_DEVICE_TOKEN_FILE` in the Magpie service environment and restart the service if running. If you added the plugin through the UI, it can now read the mounted file. For a scripted install, run these commands in the target environment with Bash and Node.js, substituting your mount path.

```bash
git clone https://github.com/wscffaa/magpie-workbuddy-turing.git
cd magpie-workbuddy-turing
export WORKBUDDY_DEVICE_TOKEN_FILE=/run/secrets/workbuddy-device-token
bash install.sh
```

On x86_64 containers you can also follow the [Linux instructions](#linux-x86_64). Include Wine in the image and keep the SDK shim directory on a persistent volume.

## Send your first message

1. Disable `@magpie-community/opencode-workbuddy-auth` and `magpie-workbuddy-plus` in Magpie if installed. Sign out of the same account in the desktop app to avoid competing refreshes.
2. Enable `magpie-workbuddy-turing-auth` in Magpie, sign in to `workbuddy`, pick a model and send a message. International `workbuddy-ai`, API keys and known enterprise or iOA accounts keep their existing authentication.
3. To reduce request frequency, preview the [settings](examples/magpie/README.md) with `npm run configure-magpie -- --dry-run` from the cloned directory. Quit Magpie before running `npm run configure-magpie`. This enables daily check-in, spaces quota checks at least 30 minutes apart and caps concurrent sessions at two.

## FAQ

<details>
<summary>Do I need to sign in again after 401 or 12153?</summary>

If you see only `401` or `12153`, wait before retrying. Treat network errors, `429` and `5xx` as temporary. For other refresh errors, `invalid_grant` alone means the session has expired. A `revoked` message must also include HTTP `401` or code `12153` to indicate expiration.

Once the session has expired, stop repeated refreshes, close other clients and authorize that account again on the official WorkBuddy sign-in page. Send one message. If the official page still reports revocation, contact WorkBuddy support.

</details>

<details>
<summary>Why does chat fail when I’m signed in?</summary>

- `503 turing_token_unavailable` means the plugin could not get a device token. By default it stops protected requests locally and keeps your sign-in. Check the SDK shim or mount permissions and run `npm run test:live` from the cloned directory in Magpie’s runtime environment. In file mode, check `fileMtimeMs` for the last update. A passing test confirms local token access only. WorkBuddy decides whether the session is valid.
- `503 renewal_pending` means the refresh lock is busy. Retry later.
- `429` / `11140` indicates a rate limit or account restriction. Wait for the cooldown and slow down requests. Avoid repeated sign-ins.
- `503 model_swapped` means the returned model differs from the one requested. The plugin accepts known billing aliases by default. WorkBuddy determines charges and quotas.

</details>

## Privacy and license

The plugin sends the device token to WorkBuddy in `X-Device-Token` and caches it in memory for about four minutes. The project includes no Tencent client binaries or account secrets. Keep tokens, cookies, contact details, IP addresses and full logs out of public reports.

Based on [@magpie-community/opencode-workbuddy-auth](https://github.com/magpie-community/plugins) (MIT). [MIT license](LICENSE) · [Safety and removal](SAFETY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Security reports](SECURITY.md) · [Contributing](CONTRIBUTING.md)
