# Contributing

Contributions that keep this integration clean, minimal, and faithful to upstream `@magpie-community/opencode-workbuddy-auth` are welcome.

## Development Principles

1. **Minimal diff on `index.mjs`:** Keep upstream provider logic untouched whenever possible; isolate Turing Shield logic inside `turing-token.mjs`, `turing-worker.cjs`, and `shim/`.
2. **Never commit native binaries:** `.node` files and `shim/build/` are gitignored and enforced in CI.
3. **Never include secrets or PII:** Test fixtures must use synthetic headers/directories only.

## Local Checks

Run `npm test` with Node.js 20 or later. On Windows this also runs isolated tests with synthetic fixtures. No WorkBuddy installation or account is required.

Follow the syntax checks in [CI](.github/workflows/ci.yml) before submitting a PR. Run `bash -n` separately for each shell script and `node --check` separately for each JavaScript file.

For an optional live check on macOS, Linux x86_64, WSL2 or Windows x64 (experimental), follow the platform prerequisites in [the README](README.en.md#quick-start) and run the following commands from the repository root.

```sh
npm run setup-shim
npm run test:live
```

Share only the live test's JSON summary. It reports the platform, mode, token length and timings.
