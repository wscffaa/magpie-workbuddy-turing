import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const script = fileURLToPath(new URL("../scripts/configure-magpie.mjs", import.meta.url))
const account = "synthetic-account@fixture.invalid"
const secret = "synthetic-credential-value"

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "wb-configure-fixture-"))
  const config = join(root, "magpie")
  const shim = join(root, "shim")
  const bin = join(root, "bin")
  mkdirSync(config)
  mkdirSync(bin)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (name, data) => writeFileSync(join(config, name), JSON.stringify(data), { mode: 0o600 })
  const read = name => JSON.parse(readFileSync(join(config, name), "utf8"))
  const runWithNode = (nodeArgs, ...args) => spawnSync(process.execPath, [...nodeArgs, script, "--magpie-dir", config, "--shim-dir", shim, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: root,
      USERPROFILE: root,
      LOCALAPPDATA: root,
      MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1",
      WORKBUDDY_DEVICE_TOKEN_FILE: join(root, "absent-token"),
      WORKBUDDY_APP_PATH: join(root, "absent-app"),
      PATH: [bin, process.env.PATH].join(delimiter),
    },
  })
  const run = (...args) => runWithNode([], ...args)
  return { root, config, shim, bin, write, read, run, runWithNode }
}

function success(run) {
  assert.ifError(run.error)
  assert.equal(run.status, 0, run.stderr)
  for (const value of [account, secret]) {
    assert.equal(run.stdout.includes(value), false)
    assert.equal(run.stderr.includes(value), false)
  }
  return JSON.parse(run.stdout)
}

test("dry run reads flat domestic OAuth keys and reports preflight with no writes or CLI", t => {
  const f = fixture(t)
  const unexpected = join(f.root, "cli-ran")
  writeFileSync(join(f.bin, "magpie"), `#!/bin/sh\ntouch "${unexpected}"\n`, { mode: 0o700 })
  f.write("plugin-auth.json", {
    workbuddy: { type: "oauth", access: secret },
    [`workbuddy#${account}`]: { type: "oauth", refresh: secret },
    "workbuddy-ai#other": { type: "oauth" },
    "workbuddy#key": { type: "api" },
  })
  f.write("settings.json", { trayUsageEvery: 10, extra: account })
  f.write("providers.json", { providers: [{ id: "workbuddy", models: ["hy4.1-flash", "existing"] }] })
  f.write("plugins.json", { plugins: [{ name: "@magpie-community/opencode-workbuddy-auth", enabled: true }, { id: "magpie-workbuddy-plus", disabled: true }] })
  const original = Object.fromEntries(readdirSync(f.config).map(name => [name, readFileSync(join(f.config, name))]))
  const plan = success(f.run("--dry-run"))
  assert.equal(plan.dryRun, true)
  assert.equal(plan.domesticAccountCount, 2)
  assert.equal(plan.profile, "pool")
  assert.equal(plan.workbuddy.maxRPM, 5)
  assert.equal(plan.workbuddy.removedHy41Flash, true)
  assert.equal(plan.deviceToken.readyOnDisk, false)
  assert.match(plan.warnings.join("\n"), /token-file-missing.*npm run setup-shim.*npm run test:live/)
  assert.match(plan.warnings.join("\n"), /magpie plugin off @magpie-community\/opencode-workbuddy-auth/)
  assert.doesNotMatch(plan.warnings.join("\n"), /magpie plugin off magpie-workbuddy-plus/)
  assert.deepEqual(readdirSync(f.config), Object.keys(original))
  for (const [name, bytes] of Object.entries(original)) assert.deepEqual(readFileSync(join(f.config, name)), bytes)
  assert.equal(existsSync(f.shim), false)
  assert.equal(existsSync(unexpected), false)
})

test("plugin inspection resolves npm specs, honors off flags and redacts unsafe selectors", t => {
  const f = fixture(t)
  const stock = "@magpie-community/opencode-workbuddy-auth"
  const plus = "magpie-workbuddy-plus"
  const warnings = () => success(f.run("--dry-run")).warnings.filter(warning => warning.includes("conflicting plugin"))
  f.write("plugins.json", { plugins: [{ spec: `npm:${stock}@0.2.92` }, { spec: `npm:${plus}` }] })
  assert.deepEqual(warnings(), [stock + "@0.2.92", plus].map(spec =>
    `Disable conflicting plugin in the target Magpie instance with 'magpie plugin off npm:${spec}'.`))

  f.write("plugins.json", { plugins: [
    { spec: `npm:${stock}@0.2.92`, off: true },
    { spec: `npm:${plus}`, off: true },
    { package: stock, enabled: false },
    { id: plus, disabled: true },
  ] })
  assert.deepEqual(warnings(), [])

  f.write("plugins.json", { plugins: [stock, { name: plus }] })
  assert.deepEqual(warnings(), [stock, plus].map(id =>
    `Disable conflicting plugin in the target Magpie instance with 'magpie plugin off ${id}'.`))

  const privateSpec = `npm:${stock}@file:${f.root}`
  f.write("plugins.json", { plugins: [{ spec: privateSpec }, { package: `npm:${plus}@^0.2.0` }, { spec: account }] })
  const checks = warnings()
  assert.deepEqual(checks, [
    `Disable conflicting plugin ${stock} in the target Magpie Plugins settings.`,
    `Disable conflicting plugin in the target Magpie instance with 'magpie plugin off "npm:${plus}@^0.2.0"'.`,
  ])
})

test("apply preserves user config and syncs four private files, with a timestamped external backup", t => {
  const f = fixture(t)
  const group = { id: "custom", routing: "rotate", members: ["other/model"] }
  const other = { id: "workbuddy-ai", maxRPM: 8 }
  const settings = { trayUsageEvery: 80, option: secret, pluginCheckins: { "workbuddy-ai": false, other: false } }
  const providers = {
    custom: 0,
    providers: [other, { id: "workbuddy", key: secret, accounts: [account], models: ["hy4.1-flash", "keep-model"] }],
    groups: [group],
  }
  f.write("settings.json", settings)
  f.write("settings.json.bak", { earlier: true })
  f.write("providers.json", providers)
  const original = Object.fromEntries(readdirSync(f.config).map(name => [name, readFileSync(join(f.config, name))]))
  const applied = success(f.run("--no-cli"))
  assert.equal(applied.profile, "single")
  assert.equal(applied.domesticAccountCount, 1)
  assert.deepEqual(f.read("settings.json"), {
    ...settings, workbuddyCheckin: true, pluginCheckins: { ...settings.pluginCheckins, workbuddy: true },
  })
  assert.deepEqual(f.read("providers.json"), {
    ...providers, providers: [other, { ...providers.providers[1], routing: "order", maxSessions: 2, maxRPM: 4, models: ["keep-model"] }],
  })

  const backupRoot = join(f.shim, "backups")
  const backupDirs = readdirSync(backupRoot)
  assert.equal(backupDirs.length, 1)
  assert.match(backupDirs[0], /^\d{4}-\d{2}-\d{2}T/)
  const backup = join(backupRoot, backupDirs[0])
  for (const [name, bytes] of Object.entries(original)) {
    assert.deepEqual(readFileSync(join(backup, name)), bytes)
    if (process.platform !== "win32") assert.equal(statSync(join(backup, name)).mode & 0o777, 0o600)
  }
  assert.deepEqual(readdirSync(f.config), ["providers.json", "providers.json.bak", "settings.json", "settings.json.bak"])
  for (const file of ["providers.json", "settings.json"]) {
    assert.deepEqual(readFileSync(join(f.config, file)), readFileSync(join(f.config, file + ".bak")))
    if (process.platform !== "win32") {
      assert.equal(statSync(join(f.config, file)).mode & 0o777, 0o600)
      assert.equal(statSync(join(f.config, file + ".bak")).mode & 0o777, 0o600)
    }
  }
  assert.deepEqual(success(f.run("--no-cli")).changes, [])
  assert.deepEqual(readdirSync(backupRoot), backupDirs)
})

test("explicit pool bootstraps missing config and small or empty desktop auth files are only stat'ed", t => {
  const f = fixture(t)
  const base = process.platform === "darwin" ? join(f.root, "Library", "Application Support")
    : process.platform === "win32" ? f.root : join(f.root, ".local", "share")
  const auth = join(base, "CodeBuddyExtension", "Data", "Public", "auth")
  mkdirSync(auth, { recursive: true })
  writeFileSync(join(auth, "empty.info"), "")
  assert.equal(success(f.run("--dry-run")).desktop.authFilePresent, false)
  writeFileSync(join(auth, "app.info"), secret, { mode: 0o000 })
  const plan = success(f.run("--profile", "pool", "--no-cli"))
  assert.equal(plan.domesticAccountCount, null)
  assert.equal(plan.desktop.authFilePresent, true)
  assert.match(plan.warnings.join("\n"), /Sign out inside WorkBuddy\.app/)
  assert.equal(f.read("settings.json").trayUsageEvery, 30)
  assert.deepEqual(f.read("providers.json").providers, [{
    id: "workbuddy", routing: "order", maxSessions: 2, maxRPM: 5,
    models: ["deepseek-v4.1-flash", "deepseek-v4-pro", "glm-5.4", "minimax-m4"],
  }])
})

test("malformed config text and nested backups are rejected without modifying files", t => {
  const f = fixture(t)
  const corrupt = `{${secret}`
  writeFileSync(join(f.config, "providers.json"), corrupt)
  const invalid = f.run("--no-cli")
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /providers\.json contains invalid JSON/)
  assert.doesNotMatch(invalid.stderr, new RegExp(secret))
  assert.equal(readFileSync(join(f.config, "providers.json"), "utf8"), corrupt)
  assert.equal(existsSync(f.shim), false)

  const nested = f.run("--shim-dir", join(f.config, "nested"), "--dry-run")
  assert.equal(nested.status, 1)
  assert.match(nested.stderr, /outside the Magpie config directory/)
  assert.equal(existsSync(join(f.config, "nested")), false)
  if (process.platform !== "win32") {
    symlinkSync(f.config, f.shim, "dir")
    assert.match(f.run("--dry-run").stderr, /outside the Magpie config directory/)
  }
})

test("a competing apply leaves the config and lock untouched", t => {
  const f = fixture(t)
  f.write(".configure-magpie.lock", { running: true })
  const busy = f.run("--no-cli")
  assert.equal(busy.status, 1)
  assert.match(busy.stderr, /Another configuration run/)
  assert.deepEqual(readdirSync(f.config), [".configure-magpie.lock"])
  assert.equal(existsSync(f.shim), false)
})

test("Magpie CLI inspection targets the selected instance and prints only allowlisted plugin names", { skip: process.platform === "win32" }, t => {
  const f = fixture(t)
  const called = join(f.root, "cli-called")
  writeFileSync(join(f.bin, "magpie"), `#!/bin/sh
[ "$*" = 'plugin list --json' ] && [ "$XDG_CONFIG_HOME/magpie" = "$MAGPIE_CONFIG_DIR" ] || exit 2
touch "${called}"
printf '%s\\n' '${JSON.stringify([{ name: "@magpie-community/opencode-workbuddy-auth", enabled: true }, { name: "magpie-workbuddy-plus" }, { name: account }])}'
`, { mode: 0o700 })
  for (const args of [["--dry-run"], ["--no-cli"]]) {
    success(f.run(...args))
    assert.equal(existsSync(called), false)
  }
  const plan = success(f.run())
  assert.equal(existsSync(called), true)
  assert.match(plan.warnings.join("\n"), /magpie plugin off @magpie-community\/opencode-workbuddy-auth/)
  assert.match(plan.warnings.join("\n"), /magpie plugin off magpie-workbuddy-plus/)
})

test("an interrupted pair replacement restores the prior bytes and cleans the temporary files", t => {
  const f = fixture(t)
  f.write("settings.json", { trayUsageEvery: 4 })
  f.write("settings.json.bak", { trayUsageEvery: 3 })
  f.write("providers.json", { providers: [] })
  const original = Object.fromEntries(readdirSync(f.config).map(name => [name, readFileSync(join(f.config, name))]))
  const fault = join(f.root, "rename-fault.mjs")
  writeFileSync(fault, `
    import fs from "node:fs"
    import { syncBuiltinESMExports } from "node:module"
    const rename = fs.renameSync
    const target = ${JSON.stringify(join(f.config, "settings.json.bak"))}
    fs.renameSync = (from, to) => {
      if (to === target) throw new Error("fixture rename fault")
      return rename(from, to)
    }
    syncBuiltinESMExports()
  `)
  const rejected = f.runWithNode(["--import", pathToFileURL(fault).href], "--no-cli")
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /Could not configure Magpie/)
  assert.deepEqual(readdirSync(f.config), Object.keys(original))
  for (const [name, bytes] of Object.entries(original)) assert.deepEqual(readFileSync(join(f.config, name)), bytes)
  assert.equal(readdirSync(join(f.shim, "backups")).length, 1)
})
