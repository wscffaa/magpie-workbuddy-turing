import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import {
  chmodSync, closeSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { isDeepStrictEqual, parseArgs } from "node:util"
import { getTuringStatus, TURING_SETUP } from "../turing-token.mjs"

const conflicts = ["@magpie-community/opencode-workbuddy-auth", "magpie-workbuddy-plus"]
const record = value => value !== null && typeof value === "object" && !Array.isArray(value)
const loadExample = file => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"))

class ConfigError extends Error {}

function snapshot(path) {
  try {
    const stat = lstatSync(path)
    if (!stat.isFile()) throw new ConfigError(`${basename(path)} must be a regular file.`)
    return { data: readFileSync(path), mode: stat.mode & 0o777 }
  } catch (error) {
    if (error.code === "ENOENT") return null
    throw error
  }
}

function parseConfig(file, saved) {
  if (!saved) return {}
  try {
    return JSON.parse(saved.data)
  } catch {
    throw new ConfigError(`${file} contains invalid JSON.`)
  }
}

function canonical(path) {
  try {
    return realpathSync(path)
  } catch (error) {
    if (error.code !== "ENOENT" || dirname(path) === path) throw error
    return join(canonical(dirname(path)), basename(path))
  }
}

function assertOutside(configDir, backupRoot) {
  const rel = relative(canonical(configDir), canonical(backupRoot))
  if (!rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep))) {
    throw new ConfigError("Choose a shim backup directory outside the Magpie config directory.")
  }
}

function countAccounts(auth, provider) {
  const accounts = value => (Array.isArray(value) ? value : record(value) ? Object.values(value) : [])
    .filter(account => account && account.type !== "api" && account.source !== "key").length
  const saved = record(auth) ? Object.entries(auth).reduce((total, [id, value]) => {
    if (id !== "workbuddy" && !id.startsWith("workbuddy#")) return total
    if (Array.isArray(value)) return total + accounts(value)
    if (!record(value)) return total
    if (value.accounts != null) return total + accounts(value.accounts)
    return total + accounts([value])
  }, 0) : 0
  return saved || accounts(provider?.accounts)
}

function desktopStatus() {
  const home = homedir()
  const app = process.platform === "darwin"
    ? process.env.WORKBUDDY_APP_PATH || "/Applications/WorkBuddy.app"
    : process.env.WORKBUDDY_APP_PATH
  const base = process.platform === "darwin" ? join(home, "Library", "Application Support")
    : process.platform === "win32" ? process.env.LOCALAPPDATA || join(home, "AppData", "Local")
    : join(home, ".local", "share")
  const auth = join(base, "CodeBuddyExtension", "Data", "Public", "auth")
  const stat = path => statSync(path, { throwIfNoEntry: false })
  return {
    appPresent: !!app && !!stat(app)?.isDirectory(),
    authFilePresent: stat(auth)?.isDirectory() === true && readdirSync(auth).some(name => {
      if (!name.endsWith(".info")) return false
      const info = stat(join(auth, name))
      return info?.isFile() === true && info.size > 0
    }),
  }
}

const npmVersion = /^(?:[~^]|[<>]=?|=)? *v?(?:\d+|x|\*)(?:\.(?:\d+|x|\*)){0,2}(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?$/i

function conflictPlugin(value) {
  if (typeof value !== "string") return null
  const spec = value.trim()
  const match = /^(?:npm:)?(@[^/@]+\/[^@]+|[^@]+)(?:@(.*))?$/.exec(spec)
  if (!match || !conflicts.includes(match[1])) return null
  const [, id, version] = match
  const safeRange = version === undefined || version.split(/ *\|\| */).every(range =>
    range.trim().replace(/([~^<>=]+) +/g, "$1").split(/ +- +| +/).every(term => npmVersion.test(term)))
  return { id, selector: safeRange ? spec : null }
}

function enabledPlugins(config) {
  const rows = config?.plugins ?? config
  const entries = Array.isArray(rows) ? rows.map(row => [null, row]) : record(rows) ? Object.entries(rows) : []
  const enabled = new Map()
  for (const [key, row] of entries) {
    if (!row || row.off === true || row.enabled === false || row.disabled === true || row.active === false) continue
    const details = record(row) ? [row.spec, key, row.name, row.package, row.id] : [row, key]
    const plugin = details.map(conflictPlugin).find(Boolean)
    if (!plugin) continue
    // Magpie resolves the installed spec exactly. A local spec is never printed.
    if (typeof row.spec === "string" && !conflictPlugin(row.spec)) plugin.selector = null
    enabled.set(plugin.selector ?? `manual:${plugin.id}`, plugin)
  }
  return enabled.values()
}

function checkPlugins(configDir, dryRun, noCli, warnings) {
  let config = null
  try {
    const saved = snapshot(join(configDir, "plugins.json"))
    if (saved) config = parseConfig("plugins.json", saved)
  } catch {
    warnings.push("Could not inspect plugins.json. Check the enabled plugins in Magpie.")
  }
  if (!config && !dryRun && !noCli && process.platform !== "win32" && basename(configDir) === "magpie") {
    const result = spawnSync("magpie", ["plugin", "list", "--json"], {
      env: { ...process.env, MAGPIE_CONFIG_DIR: configDir, XDG_CONFIG_HOME: dirname(configDir) },
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    })
    if (result.status === 0) {
      try { config = JSON.parse(result.stdout) } catch {}
    }
  }
  if (!config) {
    warnings.push("Plugin status is unverified. In the target Magpie instance, check 'magpie plugin list' for the stock WorkBuddy plugin and magpie-workbuddy-plus.")
  }
  for (const { id, selector } of enabledPlugins(config)) {
    if (!selector) {
      warnings.push(`Disable conflicting plugin ${id} in the target Magpie Plugins settings.`)
      continue
    }
    const arg = /^[a-z0-9:@/._+-]+$/i.test(selector) ? selector : `"${selector}"`
    warnings.push(`Disable conflicting plugin in the target Magpie instance with 'magpie plugin off ${arg}'.`)
  }
}

function stage(path, contents, mode = 0o600) {
  const temporary = join(dirname(path), `.tmp-${process.pid}-${randomUUID()}`)
  const fd = openSync(temporary, "wx", 0o600)
  try {
    try {
      writeFileSync(fd, contents)
      chmodSync(temporary, mode)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  } catch (error) {
    unlinkSync(temporary)
    throw error
  }
  return temporary
}

function removeTemporary(path) {
  try {
    unlinkSync(path)
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
}

function writeAtomically(path, data, mode) {
  const temporary = stage(path, data, mode)
  try { renameSync(temporary, path) } finally { removeTemporary(temporary) }
}

function writeConfiguration(configDir, backupRoot, files, changes) {
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  const lock = join(configDir, ".configure-magpie.lock")
  try {
    closeSync(openSync(lock, "wx", 0o600))
  } catch (error) {
    if (error.code === "EEXIST") throw new ConfigError("Another configuration run holds .configure-magpie.lock.")
    throw error
  }
  const pending = []
  const written = []
  try {
    mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
    assertOutside(configDir, backupRoot)
    for (const file of files) {
      if (!isDeepStrictEqual(snapshot(file.path), file.before)) {
        throw new ConfigError("A config file changed while planning. Close Magpie and retry.")
      }
    }
    if (files.some(file => file.before)) {
      const timestamp = new Date().toISOString().replaceAll(":", "-")
      const backup = mkdtempSync(join(backupRoot, timestamp + "-"))
      for (const file of files.filter(file => file.before)) {
        writeAtomically(join(backup, basename(file.path)), file.before.data)
      }
    }
    for (const file of changes) pending.push({ file, temporary: stage(file.path, file.data) })
    for (const entry of pending) {
      renameSync(entry.temporary, entry.file.path)
      written.push(entry.file)
    }
  } catch (error) {
    let restored = true
    for (const file of written.reverse()) {
      try {
        if (!snapshot(file.path)?.data.equals(file.data)) {
          restored = false
        } else if (file.before) {
          writeAtomically(file.path, file.before.data, file.before.mode)
        } else {
          unlinkSync(file.path)
        }
      } catch {
        restored = false
      }
    }
    if (!restored) throw new ConfigError("Could not restore every file. Check the timestamped backup before retrying.")
    throw error
  } finally {
    try {
      for (const entry of pending) removeTemporary(entry.temporary)
    } finally {
      removeTemporary(lock)
    }
  }
}

function configure() {
  let options
  try {
    options = parseArgs({ options: {
      "dry-run": { type: "boolean" },
      profile: { type: "string", default: "auto" },
      "magpie-dir": { type: "string" },
      "shim-dir": { type: "string" },
      "no-cli": { type: "boolean" },
    } }).values
  } catch {
    throw new ConfigError("Usage: configure-magpie [--dry-run] [--profile auto|single|pool] [--magpie-dir PATH] [--shim-dir PATH] [--no-cli]")
  }
  if (!["auto", "single", "pool"].includes(options.profile)) throw new ConfigError("Profile must be auto, single or pool.")
  if (options["magpie-dir"] === "" || options["shim-dir"] === "") throw new ConfigError("Directory arguments must be non-empty.")

  const dryRun = options["dry-run"] === true
  const configDir = resolve(options["magpie-dir"] ?? (process.env.MAGPIE_CONFIG_DIR || join(homedir(), ".config", "magpie")))
  const defaultShim = process.platform === "win32"
    ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "magpie-workbuddy-turing-shim")
    : join(homedir(), ".local", "share", "magpie-workbuddy-turing-shim")
  const shimDir = resolve(options["shim-dir"] ?? (process.env.WORKBUDDY_TURING_SHIM_DIR || defaultShim))
  const backupRoot = join(shimDir, "backups")
  assertOutside(configDir, backupRoot)

  const files = ["settings.json", "settings.json.bak", "providers.json", "providers.json.bak"].map(name => {
    const path = join(configDir, name)
    return { path, before: snapshot(path) }
  })
  const [settings, , providers] = files
  const oldSettings = parseConfig("settings.json", settings.before)
  const oldProviders = parseConfig("providers.json", providers.before)
  if (!record(oldSettings) || ("pluginCheckins" in oldSettings && !record(oldSettings.pluginCheckins))) {
    throw new ConfigError("Expected a settings.json object with an optional pluginCheckins object.")
  }
  if (!record(oldProviders) || ("providers" in oldProviders && !Array.isArray(oldProviders.providers))) {
    throw new ConfigError("Expected a providers.json object with an optional providers array.")
  }
  const previous = oldProviders.providers?.find(provider => provider?.id === "workbuddy")
  if (previous?.models != null && !Array.isArray(previous.models)) {
    throw new ConfigError("Expected the WorkBuddy models setting to be an array.")
  }
  const warnings = []
  let domesticAccountCount = null
  if (options.profile === "auto") {
    let auth
    try { auth = parseConfig("plugin-auth.json", snapshot(join(configDir, "plugin-auth.json"))) } catch {
      warnings.push("Could not inspect plugin-auth.json. Using the domestic provider account list if available.")
    }
    domesticAccountCount = countAccounts(auth, previous)
  }
  const profile = options.profile === "auto" ? domesticAccountCount <= 1 ? "single" : "pool" : options.profile
  const settingsExample = loadExample("../examples/magpie/settings.workbuddy.json")
  const providerExample = loadExample(profile === "single"
    ? "../examples/magpie/providers.single-account.json"
    : "../examples/magpie/providers.multi-account-pool.json").providers[0]
  const newSettings = {
    ...oldSettings,
    trayUsageEvery: Math.max(typeof oldSettings.trayUsageEvery === "number" ? oldSettings.trayUsageEvery : 0, settingsExample.trayUsageEvery),
    workbuddyCheckin: settingsExample.workbuddyCheckin,
    pluginCheckins: { ...oldSettings.pluginCheckins, workbuddy: settingsExample.pluginCheckins.workbuddy },
  }
  const workbuddy = {
    ...previous,
    ...providerExample,
    models: previous?.models?.filter(model => model !== "hy4.1-flash") ?? providerExample.models,
  }
  const newProviders = {
    ...oldProviders,
    providers: previous
      ? oldProviders.providers.map(provider => provider === previous ? workbuddy : provider)
      : [...(oldProviders.providers ?? []), workbuddy],
  }

  for (const [index, before, after] of [[0, oldSettings, newSettings], [2, oldProviders, newProviders]]) {
    const saved = files[index].before
    const data = saved && isDeepStrictEqual(before, after) ? saved.data : Buffer.from(JSON.stringify(after, null, 2) + "\n")
    files[index].data = files[index + 1].data = data
  }
  const changes = files.filter(file => !file.before || !file.before.data.equals(file.data) ||
    (process.platform !== "win32" && file.before.mode !== 0o600))
  const { mode, disabled, onDiskError, readyOnDisk } = getTuringStatus({ checkOnDisk: true })
  if (onDiskError) warnings.push(`Device-token preflight: ${onDiskError}. ${TURING_SETUP}.`)
  if (disabled) warnings.push("Device-token attachment is disabled. Unset MAGPIE_WORKBUDDY_DEVICE_TOKEN to enable it.")
  let desktop
  try {
    desktop = desktopStatus()
  } catch {
    desktop = null
    warnings.push("Could not check desktop sign-in metadata. Sign out inside WorkBuddy.app before using the same account in Magpie.")
  }
  if (desktop?.appPresent || desktop?.authFilePresent) {
    warnings.push("Sign out inside WorkBuddy.app before using the same account in Magpie. Two clients can collide when renewing a single-use refresh token.")
  }

  checkPlugins(configDir, dryRun, options["no-cli"], warnings)
  if (!dryRun && changes.length) writeConfiguration(configDir, backupRoot, files, changes)
  return {
    dryRun,
    profile,
    domesticAccountCount,
    changes: changes.map(file => basename(file.path)),
    settings: { trayUsageEvery: newSettings.trayUsageEvery, workbuddyCheckin: true, pluginCheckins: { workbuddy: true } },
    workbuddy: { routing: "order", maxSessions: 2, maxRPM: workbuddy.maxRPM, removedHy41Flash: previous?.models?.includes("hy4.1-flash") === true },
    deviceToken: { readyOnDisk, mode },
    desktop,
    warnings,
  }
}

try {
  console.log(JSON.stringify(configure(), null, 2))
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof ConfigError ? error.message : "Could not configure Magpie. Check directory permissions and retry." }))
  process.exitCode = 1
}
