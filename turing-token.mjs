import { spawn } from "node:child_process"
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { windowsRuntime, windowsWorkerEnv } from "./windows-client.mjs"
import sdkFiles from "./shim/sdk.cjs"

const WORKER_PATH = fileURLToPath(new URL("./turing-worker.cjs", import.meta.url))
const resolveEntry = createRequire(import.meta.url).resolve
const REFRESH_INTERVAL_MS = 4 * 60 * 1000 // time in memory before looking up a token again
const TOKEN_MAX_AGE_MS = 5 * 60 * 1000    // time in memory allowed if reacquisition fails
const FAIL_BACKOFF_MS = 60 * 1000
const STRUCTURAL_BACKOFF_MS = 10 * 60 * 1000
const NATIVE_TIMEOUT_MS = 15_000
const WINE_TIMEOUT_MS = 25_000
const MAX_TOKEN_FILE_BYTES = 65536
const MAX_WORKER_STDOUT_BYTES = 131072
const FILE_TOO_LARGE = Symbol("file too large")
const WORKER_REASONS = new Set(["timeout", "no-dir", "load-failed", "bad-sdk", "unsupported", "configure-failed", "empty", "fetch-failed"])

const DEFAULT_SHIM_DIRS = [
  join(homedir(), ".local", "share", "magpie-workbuddy-turing-shim"),
  join(homedir(), ".dsh", "turing-sdk-macos-shim"),
]
const DEFAULT_APP_SDK_DIR = join(
  process.env.WORKBUDDY_APP_PATH || "/Applications/WorkBuddy.app",
  "Contents",
  "Resources",
  "app.asar.unpacked",
  "native",
  "turing-sdk",
)

let cache = null // { token, fetchedAt, ms, fileMtimeMs? }
let lastError = null
let nextRetryAt = 0
let inFlight = null

function disabled() {
  const v = (process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN || "").trim().toLowerCase()
  return v === "0" || v === "false" || v === "off" || v === "no"
}

function failOpen() {
  return /^(1|true|yes|on)$/i.test((process.env.MAGPIE_WORKBUDDY_FAIL_OPEN || "").trim())
}

export const TURING_SETUP = "Run 'bash install.sh' or 'npm run setup-shim' (Windows: 'install.ps1') and verify with 'npm run test:live'"

export class TuringTokenUnavailableError extends Error {
  constructor(reason) {
    super(`WorkBuddy CN device token unavailable (${reason}). ${TURING_SETUP}.`)
    this.name = "TuringTokenUnavailableError"
    this.code = "turing_token_unavailable"
    this.status = 503
    this.reason = reason
  }
}

function resolveNodeBin() {
  if (process.platform === "win32") {
    const bins = [
      process.env.WORKBUDDY_NODE_BIN,
      !process.versions.electron && !process.versions.bun && process.execPath,
      join(process.env.ProgramFiles || "C:\\Program Files", "nodejs", "node.exe"),
      join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Programs", "nodejs", "node.exe"),
    ]
    return bins.find(bin => bin && (bin === "node.exe" || bin === "node" || existsSync(bin))) || "node.exe"
  }
  for (const cand of [
    process.env.WORKBUDDY_NODE_BIN,
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
    "/usr/bin/node",
    "node",
  ]) {
    if (!cand) continue
    if (cand === "node" || existsSync(cand)) return cand
  }
  return "node"
}

function toWinePath(posixPath) {
  return "Z:" + String(posixPath).replace(/\//g, "\\")
}

function toWslWinPath(posixPath) {
  const m = /^\/mnt\/([a-zA-Z])\/(.*)$/.exec(String(posixPath))
  if (!m) return ""
  return `${m[1].toUpperCase()}:\\${m[2].replace(/\//g, "\\")}`
}

function readBoundedFile(path, maxBytes) {
  // Keep symlinks usable for mounted secrets. Check and read the same open file.
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
  try {
    const st = fstatSync(fd)
    if (!st.isFile() || st.size <= 0) return null
    if (st.size > maxBytes) return FILE_TOO_LARGE
    const buffer = Buffer.allocUnsafe(maxBytes + 1)
    let bytes = 0
    while (bytes <= maxBytes) {
      const count = readSync(fd, buffer, bytes, buffer.length - bytes, null)
      if (!count) return { content: buffer.toString("utf8", 0, bytes), mtimeMs: st.mtimeMs }
      bytes += count
    }
    return FILE_TOO_LARGE
  } finally {
    closeSync(fd)
  }
}

function validDeviceToken(token) {
  return token.length >= 100 && /^v3:[\x21-\x7e]+$/.test(token)
}

function readTokenFile(filePath) {
  const p = String(filePath || "").trim()
  if (!p) return { token: "", error: "token-file-missing" }
  try {
    const file = readBoundedFile(p, MAX_TOKEN_FILE_BYTES)
    if (file === null || file === FILE_TOO_LARGE) return { token: "", error: "token-file-invalid-size" }
    const raw = file.content.trim()
    if (!raw) return { token: "", error: "token-file-empty" }
    let tok = raw
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw)
      tok = typeof parsed?.token === "string" ? parsed.token.trim() : ""
    }
    if (!validDeviceToken(tok)) {
      return { token: "", error: "token-file-malformed" }
    }
    return { token: tok, error: null, mtimeMs: file.mtimeMs }
  } catch (error) {
    return { token: "", error: error.code === "ENOENT" ? "token-file-missing" : "token-file-unreadable" }
  }
}

function resolveShimCandidates() {
  const custom = (process.env.WORKBUDDY_TURING_SHIM_DIR || "").trim()
  return custom ? [custom, ...DEFAULT_SHIM_DIRS] : DEFAULT_SHIM_DIRS
}

function loadLinuxRunner() {
  for (const dir of resolveShimCandidates()) {
    const manifestPath = join(dir, "runner.json")
    if (!existsSync(manifestPath)) continue
    try {
      const cfg = JSON.parse(readFileSync(manifestPath, "utf8"))
      if (cfg?.mode === "wine" && cfg.wineBin && cfg.nodeExe && cfg.sdkDirLinux) {
        if (
          existsSync(cfg.wineBin) &&
          existsSync(cfg.nodeExe) &&
          existsSync(join(cfg.sdkDirLinux, "build", "Release", "turing_sdk.node"))
        ) {
          return {
            mode: "wine",
            shimDir: dir,
            wineBin: cfg.wineBin,
            winePrefix: cfg.winePrefix || join(dir, ".wineprefix"),
            nodeExe: cfg.nodeExe,
            sdkDir: cfg.sdkDirLinux,
            sdkDirWin: cfg.sdkDirWin || toWinePath(cfg.sdkDirLinux),
          }
        }
      }
      if (cfg?.mode === "wsl" && cfg.nodeExe && cfg.sdkDirLinux) {
        if (
          existsSync(cfg.nodeExe) &&
          existsSync(join(cfg.sdkDirLinux, "build", "Release", "turing_sdk.node"))
        ) {
          return {
            mode: "wsl",
            shimDir: dir,
            nodeExe: cfg.nodeExe,
            sdkDir: cfg.sdkDirLinux,
            sdkDirWin: cfg.sdkDirWin || toWslWinPath(cfg.sdkDirLinux),
          }
        }
      }
    } catch {}
  }
  return null
}

function macNativeRuntime(dir, allowRaw) {
  try {
    dir = resolve(dir)
    const release = join(dir, "build", "Release")
    const addon = join(release, "turing_sdk.node")
    const copy = join(dir, "sdk")
    const pump = join(dir, "cfpump.node")
    const isFile = path => statSync(path, { throwIfNoEntry: false })?.isFile() === true
    const hasCopy = existsSync(copy)
    const shimLayout = hasCopy || existsSync(join(dir, "cfpump.c")) || existsSync(pump) ||
      lstatSync(addon, { throwIfNoEntry: false })?.isSymbolicLink()
    const raw = allowRaw && !shimLayout &&
      (isFile(join(dir, "turing-sdk-variant.json")) || isFile(join(release, "turing-sdk-variant.json")))
    if (!raw && (!isFile(join(dir, "index.cjs")) || !isFile(pump))) return null
    const nativeAddon = hasCopy ? join(copy, "build", "Release", "turing_sdk.node") : addon
    if (!isFile(nativeAddon)) return null
    resolveEntry(dir)
    if (hasCopy) resolveEntry(copy)
    return { mode: "native", sdkDir: dir, variantAddon: realpathSync(nativeAddon) }
  } catch {
    return null
  }
}

function resolveRuntime() {
  const tokenFile = (process.env.WORKBUDDY_DEVICE_TOKEN_FILE || "").trim()
  if (tokenFile) {
    return { mode: "file", sdkDir: tokenFile }
  }
  if (process.platform === "win32") return windowsRuntime(DEFAULT_SHIM_DIRS)
  const envDir = (process.env.WORKBUDDY_TURING_SDK_DIR || "").trim()
  if (envDir) {
    if (process.platform === "darwin") return macNativeRuntime(envDir, true)
    return existsSync(join(envDir, "build", "Release", "turing_sdk.node"))
      ? { mode: "native", sdkDir: envDir }
      : null
  }
  if (process.platform === "linux") {
    const runner = loadLinuxRunner()
    if (runner) return runner
  }
  for (const dir of resolveShimCandidates()) {
    if (process.platform === "darwin") {
      const runtime = macNativeRuntime(dir, false)
      if (runtime) return runtime
    } else if (existsSync(join(dir, "index.cjs")) && existsSync(join(dir, "build", "Release", "turing_sdk.node"))) {
      return { mode: "native", sdkDir: dir }
    }
  }
  if (process.platform !== "darwin" && existsSync(join(DEFAULT_APP_SDK_DIR, "build", "Release", "turing_sdk.node"))) {
    return { mode: "native", sdkDir: DEFAULT_APP_SDK_DIR }
  }
  return null
}

function resolveSdkDir() {
  const rt = resolveRuntime()
  return rt ? rt.sdkDir : ""
}

function isDomesticSdk(sdkDir) {
  const variantPath = join(sdkDir, "build", "Release", "turing-sdk-variant.json")
  if (!existsSync(variantPath)) return true
  try {
    const parsed = JSON.parse(readFileSync(variantPath, "utf8"))
    return parsed?.variant === "domestic"
  } catch {
    return false
  }
}

function runtimeIsDomestic(rt) {
  const addon = rt.nativeFile ?? rt.variantAddon
  return addon ? sdkFiles.isDomesticSdk(rt.sdkDir, addon) : isDomesticSdk(rt.sdkDir)
}

function parseWorkerClose({ code, signal, stdout = "", outFileContent = null }) {
  const fromOutFile = typeof outFileContent === "string"
  const rawOut = fromOutFile ? outFileContent : stdout
  const lastLine = rawOut.trim().split("\n").at(-1) || ""
  try {
    const msg = JSON.parse(lastLine)
    const tok = typeof msg?.token === "string" ? msg.token.trim() : ""
    if ((code === 0 || fromOutFile) && msg?.ok && validDeviceToken(tok)) {
      return { ok: true, token: tok, ms: msg.ms ?? 0, error: null }
    }
    return { ok: false, token: "", ms: 0, error: WORKER_REASONS.has(msg?.reason) ? msg.reason : `exit-${code}` }
  } catch {
    return {
      ok: false,
      token: "",
      ms: 0,
      error: `bad-json-exit-${code}${signal ? "-sig-" + signal : ""}`,
    }
  }
}

function spawnWorkerOnce(rt) {
  const timeoutMs = rt.mode === "wine" ? WINE_TIMEOUT_MS : NATIVE_TIMEOUT_MS
  let cmd = ""
  let args = []
  let outTempDir = ""
  let outFileLinux = ""
  const baseEnv = {
    ...(rt.nativeFile ? windowsWorkerEnv(rt) : process.env),
    PATH: process.env.PATH || "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    HOME: process.env.HOME || homedir(),
    TURING_TIMEOUT_MS: String(timeoutMs),
    TURING_CHANNEL_ID: process.env.WORKBUDDY_TURING_CHANNEL_ID || "109144",
    TURING_PRODUCT_NAME: "WorkBuddy",
    TURING_PRODUCT_VERSION: process.env.WORKBUDDY_APP_VERSION || "5.13.2",
    TURING_KEYCHAIN_STORAGE: "0",
  }

  if (rt.mode === "wine") {
    delete baseEnv.LD_PRELOAD
    try {
      outTempDir = mkdtempSync(join(tmpdir(), "wb-turing-"))
    } catch {
      return Promise.resolve({ tok: "", err: "wine-tempdir-failed", structural: true })
    }
    outFileLinux = join(outTempDir, "out.json")
    cmd = rt.wineBin
    args = [rt.nodeExe, toWinePath(WORKER_PATH), "token"]
    Object.assign(baseEnv, {
      WINEPREFIX: rt.winePrefix,
      WINEDEBUG: "-all",
      TURING_SDK_DIR: rt.sdkDirWin,
      TURING_OUT_FILE: toWinePath(outFileLinux),
    })
  } else if (rt.mode === "wsl") {
    const workerWin = toWslWinPath(WORKER_PATH)
    if (!rt.sdkDirWin || !workerWin) {
      return Promise.resolve({ tok: "", err: "wsl-unmapped-path", structural: true })
    }
    cmd = rt.nodeExe
    args = [workerWin, "token"]
    Object.assign(baseEnv, {
      TURING_SDK_DIR: rt.sdkDirWin,
      WSLENV: "TURING_SDK_DIR:TURING_TIMEOUT_MS:TURING_CHANNEL_ID:TURING_PRODUCT_NAME:TURING_PRODUCT_VERSION:TURING_KEYCHAIN_STORAGE",
    })
  } else {
    baseEnv.TMPDIR = process.env.TMPDIR || tmpdir()
    cmd = resolveNodeBin()
    args = [WORKER_PATH, "token"]
    baseEnv.TURING_SDK_DIR = rt.sdkDir
  }

  return new Promise((resolve) => {
    let settled = false
    const stdout = []
    let stdoutBytes = 0
    let outPoll = null
    let killTimer
    const cleanupOutFile = () => {
      if (outPoll) {
        clearInterval(outPoll)
        outPoll = null
      }
      try {
        if (outTempDir) rmSync(outTempDir, { recursive: true, force: true })
        return true
      } catch {
        return false
      }
    }
    const done = (res) => {
      if (settled) return
      settled = true
      clearTimeout(killTimer)
      resolve(cleanupOutFile() ? res : { tok: "", err: "wine-tempdir-failed", structural: true })
    }
    let child
    try {
      child = spawn(cmd, args, {
        stdio: ["ignore", outFileLinux ? "ignore" : "pipe", "ignore"],
        windowsHide: true,
        env: baseEnv,
      })
    } catch {
      return done({ tok: "", err: "spawn-failed", structural: true })
    }
    killTimer = setTimeout(() => {
      try { child.kill("SIGKILL") } catch {}
      done({ tok: "", err: "parent-timeout", structural: false })
    }, timeoutMs + 4000)
    if (typeof killTimer.unref === "function") killTimer.unref()

    const readWorkerOutput = () => {
      if (!outFileLinux) return null
      try {
        const file = readBoundedFile(outFileLinux, MAX_WORKER_STDOUT_BYTES)
        return file === FILE_TOO_LARGE ? file : file?.content ?? ""
      } catch { return null }
    }
    const finishWorkerOutput = (code, signal, outFileContent) => {
      if (outFileContent === FILE_TOO_LARGE) {
        return done({ tok: "", err: "worker-output-too-large", structural: false })
      }
      const parsed = parseWorkerClose({ code, signal, stdout: Buffer.concat(stdout, stdoutBytes).toString("utf8"), outFileContent })
      if (parsed.ok) return done({ tok: parsed.token, ms: parsed.ms, err: null, structural: false })
      done({ tok: "", err: parsed.error, structural: code === 1 })
    }

    // On Linux Wine, TuringShieldSDK.dll writes outFile atomically via renameSync
    // in ~1-2s, while background WMI/WinHTTP threads can stall CRT exit() for 60s
    // or abort during C++ static teardown. Harvest outFile as soon as it lands.
    if (outFileLinux) {
      outPoll = setInterval(() => {
        if (settled) return
        const outFileContent = readWorkerOutput()
        if (outFileContent === null) return
        try { child.kill("SIGKILL") } catch {}
        finishWorkerOutput(0, null, outFileContent)
      }, 80)
      if (typeof outPoll.unref === "function") outPoll.unref()
    }

    if (child.stdout) {
      child.stdout.on("data", (chunk) => {
        if (settled) return
        stdoutBytes += chunk.length
        if (stdoutBytes > MAX_WORKER_STDOUT_BYTES) {
          try { child.kill("SIGKILL") } catch {}
          return done({ tok: "", err: "worker-output-too-large", structural: false })
        }
        stdout.push(chunk)
      })
    }
    child.on("error", () => {
      done({ tok: "", err: "child-error", structural: true })
    })
    child.on("close", (code, signal) => {
      if (settled) return
      finishWorkerOutput(code, signal, readWorkerOutput())
    })
  })
}

async function spawnWorker() {
  const rt = resolveRuntime()
  if (!rt) {
    lastError = "sdk-missing"
    nextRetryAt = Date.now() + STRUCTURAL_BACKOFF_MS
    return ""
  }
  if (rt.mode === "file") {
    const res = readTokenFile(rt.sdkDir)
    if (res.token) {
      cache = { token: res.token, fetchedAt: Date.now(), ms: 0, fileMtimeMs: res.mtimeMs }
      lastError = null
      nextRetryAt = 0
      return res.token
    }
    lastError = res.error || "token-file-failed"
    nextRetryAt = Date.now() + FAIL_BACKOFF_MS
    return ""
  }
  if (!runtimeIsDomestic(rt)) {
    lastError = "sdk-non-domestic"
    nextRetryAt = Date.now() + STRUCTURAL_BACKOFF_MS
    return ""
  }

  const maxAttempts = rt.mode === "wine" ? 3 : 1
  let lastRes = { tok: "", err: "unknown", structural: false }
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastRes = await spawnWorkerOnce(rt)
    if (lastRes.tok) {
      cache = { token: lastRes.tok, fetchedAt: Date.now(), ms: lastRes.ms ?? 0 }
      lastError = null
      nextRetryAt = 0
      return lastRes.tok
    }
    if (lastRes.structural || attempt === maxAttempts) break
    await new Promise((r) => setTimeout(r, 300))
  }
  lastError = lastRes.err
  nextRetryAt = Date.now() + (lastRes.structural ? STRUCTURAL_BACKOFF_MS : FAIL_BACKOFF_MS)
  return ""
}

export async function getTuringToken() {
  if (disabled()) return ""
  const now = Date.now()
  if (cache && now - cache.fetchedAt < REFRESH_INTERVAL_MS) return cache.token
  if (now < nextRetryAt) {
    return cache && now - cache.fetchedAt < TOKEN_MAX_AGE_MS ? cache.token : ""
  }
  if (!inFlight) {
    inFlight = spawnWorker().finally(() => { inFlight = null })
  }
  const fresh = await inFlight
  if (fresh) return fresh
  return cache && Date.now() - cache.fetchedAt < TOKEN_MAX_AGE_MS ? cache.token : ""
}

// Attaches X-Device-Token for CN WorkBuddy ONLY; never touches workbuddy-ai or API-key sessions.
export async function attachTuringToken(site, headers, account, signal) {
  if (!site || site.ai || account?.source === "key") return false
  signal?.throwIfAborted()
  if (disabled()) return false
  const pending = getTuringToken()
  let abort
  let tok
  try {
    const cancelled = signal && new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener("abort", abort, { once: true })
    })
    tok = await (cancelled ? Promise.race([pending, cancelled]) : pending)
    signal?.throwIfAborted()
  } finally {
    if (abort) signal.removeEventListener("abort", abort)
  }
  if (!tok) {
    if (failOpen()) return false
    throw new TuringTokenUnavailableError(getTuringStatus().lastError || "shim-not-installed")
  }
  if (headers instanceof Headers) {
    headers.set("X-Device-Token", tok)
    headers.delete("X-Machine-ID")
    headers.delete("X-Session-ID")
  } else if (headers && typeof headers === "object") {
    for (const k of Object.keys(headers)) {
      if (k.toLowerCase() === "x-machine-id" || k.toLowerCase() === "x-session-id" || k.toLowerCase() === "x-device-token") {
        delete headers[k]
      }
    }
    headers["X-Device-Token"] = tok
  }
  return true
}

export function getTuringStatus({ checkOnDisk = false } = {}) {
  const rt = resolveRuntime()
  const isDisabled = disabled()
  let onDiskError = null
  if (checkOnDisk) {
    if (!rt) onDiskError = "sdk-missing"
    else if (rt.mode === "file") onDiskError = readTokenFile(rt.sdkDir).error
    else if (!runtimeIsDomestic(rt)) onDiskError = "sdk-non-domestic"
  }
  return {
    disabled: isDisabled,
    mode: rt ? rt.mode : null,
    sdkDir: rt && rt.mode !== "file" ? rt.sdkDir : null,
    cached: !!cache,
    length: cache ? cache.token.length : 0,
    ageMs: cache ? Date.now() - cache.fetchedAt : null,
    fileMtimeMs: cache?.fileMtimeMs ?? null,
    lastMs: cache ? cache.ms : null,
    lastError,
    ...(checkOnDisk ? { onDiskError, readyOnDisk: !isDisabled && onDiskError === null } : {}),
  }
}

export const _test = {
  disabled,
  isDomesticSdk,
  resolveSdkDir,
  resolveRuntime,
  resolveNodeBin,
  readTokenFile,
  parseWorkerClose,
  spawnWorkerOnce,
  toWinePath,
  toWslWinPath,
  resetCache() {
    cache = null
    lastError = null
    nextRetryAt = 0
    inFlight = null
  },
}
