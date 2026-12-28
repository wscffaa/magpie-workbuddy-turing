# Security Policy

## Reporting a Vulnerability

Please **do not** open a public GitHub Issue for security vulnerabilities, credential leaks, or token-handling flaws.

Use **GitHub Private Vulnerability Reporting** (`Security` tab -> `Report a vulnerability`) on this repository.

- **Initial acknowledgment target:** within 72 hours.
- **Triage & fix target:** best effort based on severity (critical issues prioritized).
- Please include only redacted logs — never submit access tokens, refresh tokens, cookies, `X-Device-Token` values, phone numbers, or email addresses.

## Supported Versions

Only the latest tagged release on `main` (`0.2.92-turing.x`) receives security fixes.

## Scope Notes

- General authentication/provider issues unrelated to the macOS Turing Shield shim should be reported to [`magpie-community/plugins`](https://github.com/magpie-community/plugins/issues).
- Code of Conduct reports are handled separately; see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
