import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { lstatSync, mkdtempSync, mkdirSync, realpathSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { attachTuringToken, getTuringToken, getTuringStatus, TuringTokenUnavailableError, _test } from "../turing-token.mjs"
import sdk from "../shim/sdk.cjs"
import { windowsWorkerEnv } from "../windows-client.mjs"

process.env.NODE_ENV = "test"

const WORKER_PATH = fileURLToPath(new URL("../turing-worker.cjs", import.meta.url))
const realpath = realpathSync.native || realpathSync

function setTestEnv(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const old = process.env[name]
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
    t.after(() => {
      if (old === undefined) delete process.env[name]
      else process.env[name] = old
    })
  }
}

test("international site (workbuddy-ai) is strictly exempt from token attachment", async () => {
  const headers = new Headers({ "X-Machine-ID": "keep-me", "X-Session-ID": "keep-session" })
  const attached = await attachTuringToken({ ai: true, name: "WorkBuddy AI" }, headers, { source: "oauth" })
  assert.equal(attached, false)
  assert.equal(headers.has("X-Device-Token"), false)
  assert.equal(headers.get("X-Machine-ID"), "keep-me")
  assert.equal(headers.get("X-Session-ID"), "keep-session")
})

test("API-key sessions never attach device token", async () => {
  const headers = { "X-Machine-ID": "keep-me" }
  const attached = await attachTuringToken({ ai: false, name: "WorkBuddy" }, headers, { source: "key" })
  assert.equal(attached, false)
  assert.equal("X-Device-Token" in headers, false)
  assert.equal(headers["X-Machine-ID"], "keep-me")
})

test("null or missing site is a safe no-op", async () => {
  assert.equal(await attachTuringToken(null, new Headers(), {}), false)
  assert.equal(await attachTuringToken(undefined, {}, {}), false)
})

test("MAGPIE_WORKBUDDY_DEVICE_TOKEN=0 disables injection cleanly", () => {
  const prev = process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN
  try {
    process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN = "0"
    assert.equal(_test.disabled(), true)
    assert.equal(getTuringStatus().disabled, true)

    process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN = "false"
    assert.equal(_test.disabled(), true)

    delete process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN
    assert.equal(_test.disabled(), false)
  } finally {
    if (prev === undefined) delete process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN
    else process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN = prev
  }
})

test("isDomesticSdk allows only domestic variant and fails closed on non-domestic or corrupt JSON", () => {
  const root = mkdtempSync(join(tmpdir(), "wb-turing-test-"))
  try {
    const rel = join(root, "build", "Release")
    mkdirSync(rel, { recursive: true })

    assert.equal(_test.isDomesticSdk(root), true)

    writeFileSync(join(rel, "turing-sdk-variant.json"), JSON.stringify({ variant: "domestic" }))
    assert.equal(_test.isDomesticSdk(root), true)

    writeFileSync(join(rel, "turing-sdk-variant.json"), JSON.stringify({ variant: "international" }))
    assert.equal(_test.isDomesticSdk(root), false)

    writeFileSync(join(rel, "turing-sdk-variant.json"), "{invalid json")
    assert.equal(_test.isDomesticSdk(root), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("resolveSdkDir returns empty string when explicit override lacks native binary", () => {
  const prev = process.env.WORKBUDDY_TURING_SDK_DIR
  const prevFile = process.env.WORKBUDDY_DEVICE_TOKEN_FILE
  const root = mkdtempSync(join(tmpdir(), "wb-turing-empty-"))
  try {
    delete process.env.WORKBUDDY_DEVICE_TOKEN_FILE
    process.env.WORKBUDDY_TURING_SDK_DIR = root
    assert.equal(_test.resolveSdkDir(), "")
  } finally {
    if (prev === undefined) delete process.env.WORKBUDDY_TURING_SDK_DIR
    else process.env.WORKBUDDY_TURING_SDK_DIR = prev
    if (prevFile !== undefined) process.env.WORKBUDDY_DEVICE_TOKEN_FILE = prevFile
    rmSync(root, { recursive: true, force: true })
  }
})

test("toWinePath and toWslWinPath convert Linux paths accurately", () => {
  assert.equal(_test.toWinePath("/home/ubuntu/.local/share/sdk"), "Z:\\home\\ubuntu\\.local\\share\\sdk")
  assert.equal(_test.toWslWinPath("/mnt/c/WorkBuddy"), "C:\\WorkBuddy")
  assert.equal(_test.toWslWinPath("/opt/not-drvfs"), "")
})

test("WORKBUDDY_DEVICE_TOKEN_FILE supports bare v3 token and JSON envelope", async () => {
  const prevFile = process.env.WORKBUDDY_DEVICE_TOKEN_FILE
  const root = mkdtempSync(join(tmpdir(), "wb-token-file-"))
  try {
    _test.resetCache()
    const fakeTok = "v3:" + "A".repeat(1120)
    const barePath = join(root, "bare.txt")
    writeFileSync(barePath, fakeTok + "\n")
    process.env.WORKBUDDY_DEVICE_TOKEN_FILE = barePath
    assert.equal(await getTuringToken(), fakeTok)
    assert.equal(getTuringStatus().mode, "file")

    _test.resetCache()
    const jsonPath = join(root, "cache.json")
    writeFileSync(jsonPath, JSON.stringify({ token: fakeTok }))
    process.env.WORKBUDDY_DEVICE_TOKEN_FILE = jsonPath
    const headers = new Headers({ "X-Machine-ID": "old-mid", "X-Session-ID": "old-sid" })
    assert.equal(await attachTuringToken({ ai: false }, headers, { source: "oauth" }), true)
    assert.equal(headers.get("X-Device-Token"), fakeTok)
    assert.equal(headers.has("X-Machine-ID"), false)
    assert.equal(headers.has("X-Session-ID"), false)

    _test.resetCache()
    const badPath = join(root, "bad.txt")
    writeFileSync(badPath, "not-a-v3-token")
    assert.equal(_test.readTokenFile(badPath).token, "")
    assert.equal(_test.readTokenFile(badPath).error, "token-file-malformed")
  } finally {
    _test.resetCache()
    if (prevFile === undefined) delete process.env.WORKBUDDY_DEVICE_TOKEN_FILE
    else process.env.WORKBUDDY_DEVICE_TOKEN_FILE = prevFile
    rmSync(root, { recursive: true, force: true })
  }
})

test("file-mode status reports the file's modification time with paths and tokens redacted", async t => {
  const root = mkdtempSync(join(tmpdir(), "wb-token-status-"))
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })
  const token = "v3:" + "A".repeat(1120)
  const file = join(root, "token")
  const fileMtime = new Date("2020-01-02T03:04:05Z")
  writeFileSync(file, token)
  utimesSync(file, fileMtime, fileMtime)
  setTestEnv(t, {
    WORKBUDDY_DEVICE_TOKEN_FILE: file,
    MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1",
  })
  _test.resetCache()

  assert.equal(await getTuringToken() === token, true)
  const status = getTuringStatus()
  assert.equal(status.mode, "file")
  assert.equal(status.sdkDir === null, true, "file-mode status must redact sdkDir")
  assert.equal(status.fileMtimeMs, statSync(file).mtimeMs)
  const serialized = JSON.stringify(status)
  assert.equal(serialized.includes(file) || serialized.includes(JSON.stringify(file).slice(1, -1)), false)
  assert.equal(serialized.includes(token), false)

  const { onDiskError, readyOnDisk } = getTuringStatus({ checkOnDisk: true })
  assert.equal(onDiskError, null)
  assert.equal(readyOnDisk, true)
})

test("file-mode self-test reports the token file's modification time without exposing credentials", (t) => {
  const root = mkdtempSync(join(tmpdir(), "wb-token-mtime-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const fakeToken = "v3:" + "A".repeat(1120)
  const tokenFile = join(root, "token")
  const fileMtime = new Date("2020-01-02T03:04:05Z")
  writeFileSync(tokenFile, fakeToken)
  utimesSync(tokenFile, fileMtime, fileMtime)

  const selfTest = fileURLToPath(new URL("./test-turing.mjs", import.meta.url))
  const result = spawnSync(process.execPath, [selfTest], {
    env: { ...process.env, WORKBUDDY_DEVICE_TOKEN_FILE: tokenFile, MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1" },
    encoding: "utf8",
  })
  assert.equal(result.status, 0)
  const output = JSON.parse(result.stdout)
  assert.deepEqual(Object.keys(output).sort(), ["ok", "platform", "mode", "tokenLen", "coldMs", "warmMs", "fileMtimeMs"].sort())
  assert.equal(output.ok, true)
  assert.equal(output.mode, "file")
  assert.equal(output.fileMtimeMs, fileMtime.getTime())
  assert.equal(Object.values(output).some(value => typeof value === "string" && /[\\/]|v3:/.test(value)), false,
    "self-test output must contain no paths or token prefixes")
})

test("turing-worker.cjs writes JSON payload to TURING_OUT_FILE without stdout pipes", () => {
  const root = mkdtempSync(join(tmpdir(), "wb-worker-out-"))
  try {
    const outFile = join(root, "out.json")
    const fakeSdk = join(root, "sdk")
    mkdirSync(fakeSdk, { recursive: true })
    writeFileSync(join(fakeSdk, "package.json"), '{"type":"commonjs"}')
    writeFileSync(
      join(fakeSdk, "index.js"),
      "module.exports = { isSupported: () => true, configure: () => {}, fetchDeviceToken: async () => 'v3:' + 'B'.repeat(1100) };\n",
    )
    const res = spawnSync(process.execPath, [WORKER_PATH, "token"], {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, TURING_SDK_DIR: fakeSdk, TURING_OUT_FILE: outFile },
    })
    assert.equal(res.status, 0)
    const parsed = JSON.parse(readFileSync(outFile, "utf8"))
    assert.equal(parsed.ok, true)
    assert.equal(parsed.token.length, 1103)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("parseWorkerClose accepts complete TURING_OUT_FILE v3 token even on post-flush Wine SIGABRT", () => {
  const validTok = "v3:" + "C".repeat(1130)
  const okWine = _test.parseWorkerClose({
    code: null,
    signal: "SIGABRT",
    stdout: "",
    stderr: "free(): invalid pointer",
    outFileContent: JSON.stringify({ ok: true, token: validTok, ms: 940 }) + "\n",
  })
  assert.equal(okWine.ok, true)
  assert.equal(okWine.token, validTok)
  assert.equal(okWine.ms, 940)

  const failStdout = _test.parseWorkerClose({
    code: null,
    signal: "SIGABRT",
    stdout: JSON.stringify({ ok: true, token: validTok }),
    stderr: "free(): invalid pointer",
    outFileContent: null,
  })
  assert.equal(failStdout.ok, false)

  const failMalformed = _test.parseWorkerClose({
    code: null,
    signal: "SIGABRT",
    stdout: "",
    stderr: "abort",
    outFileContent: JSON.stringify({ ok: true, token: "short" }),
  })
  assert.equal(failMalformed.ok, false)
})

test("Wine file handoff rejects output above 128 KiB with the stdout size error", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "wb-wine-output-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const limit = 128 * 1024
  const overhead = Buffer.byteLength(JSON.stringify({ ok: true, token: "v3:", ms: 1 }) + "\n")
  const cases = [
    { name: "exact limit", size: limit, hold: false, error: null },
    { name: "oversized output, worker exits", size: limit + 1, hold: false, error: "worker-output-too-large" },
    { name: "oversized output, worker waits", size: limit + 1, hold: true, error: "worker-output-too-large" },
    { name: "empty output", size: 0, hold: false, error: "bad-json-exit-0" },
    { name: "missing output", size: null, hold: false, error: "bad-json-exit-0" },
  ]
  for (const { name, size, hold, error } of cases) {
    await t.test(name, async () => {
      const writer = join(root, "writer.cjs")
      writeFileSync(writer, `
        const fs = require("node:fs")
        const output = process.env.TURING_OUT_FILE.slice(2).replaceAll(String.fromCharCode(92), "/")
        const size = ${size}
        if (size !== null) {
          const token = "v3:" + "Z".repeat(Math.max(0, size - ${overhead}))
          const content = size > 0 ? JSON.stringify({ ok: true, token, ms: 1 }) + "\\n" : ""
          fs.writeFileSync(output + ".tmp", content)
          fs.renameSync(output + ".tmp", output)
        }
        if (${hold}) setTimeout(() => {}, 10_000)
      `)
      const result = await _test.spawnWorkerOnce({
        mode: "wine",
        wineBin: process.execPath,
        nodeExe: writer,
        winePrefix: root,
        sdkDirWin: root,
      })
      assert.equal(result.err, error)
      assert.equal(result.tok.length, error ? 0 : limit - overhead + 3)
    })
  }
})

test("Wine runner fails closed with a redacted error when the temp parent is missing", async t => {
  const { _internal: { call, SITES } } = await import("../index.mjs")
  const root = mkdtempSync(join(tmpdir(), "wb-wine-tmp-"))
  const parent = join(root, "missing-private-temp")
  const sdkDirLinux = join(root, "sdk")
  const release = join(sdkDirLinux, "build", "Release")
  mkdirSync(release, { recursive: true })
  writeFileSync(join(release, "turing_sdk.node"), "fixture marker")
  writeFileSync(join(root, "runner.json"), JSON.stringify({ mode: "wine", wineBin: process.execPath, nodeExe: process.execPath, sdkDirLinux }))
  const platform = Object.getOwnPropertyDescriptor(process, "platform")
  Object.defineProperty(process, "platform", { value: "linux" })
  setTestEnv(t, {
    WORKBUDDY_TURING_SHIM_DIR: root,
    WORKBUDDY_TURING_SDK_DIR: "",
    WORKBUDDY_DEVICE_TOKEN_FILE: "",
    MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1",
    MAGPIE_WORKBUDDY_FAIL_OPEN: "0",
    TMPDIR: parent,
    TMP: parent,
    TEMP: parent,
  })
  _test.resetCache()
  t.after(() => {
    Object.defineProperty(process, "platform", platform)
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })
  const outbound = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected outbound fetch") })
  const route = "/v2/plugin/auth/state"
  const status = getTuringStatus()
  assert.equal(status.mode, "wine")
  assert.equal(status.sdkDir, sdkDirLinux)
  const stop = new Error("cancel before acquisition")
  await assert.rejects(call(SITES.workbuddy, "POST", route, {}, {}, AbortSignal.abort(stop)), stop)
  assert.equal(getTuringStatus().lastError, null)
  await assert.rejects(call(SITES.workbuddy, "POST", route), error => {
    assert.ok(error instanceof TuringTokenUnavailableError)
    assert.equal(error.status, 503)
    assert.equal(error.reason, "wine-tempdir-failed")
    assert.equal(error.message.includes(parent), false)
    return true
  })
  assert.equal(getTuringStatus().lastError, "wine-tempdir-failed")
  assert.equal(outbound.mock.callCount(), 0)
})

test("Windows SDK discovery accepts build/Release/turing_sdk.node and a root-level addon", () => {
  const root = mkdtempSync(join(tmpdir(), "wb-turing-native-"))
  try {
    assert.equal(sdk.nativeFile(root), "")
    writeFileSync(join(root, "turing_sdk.node"), "stub")
    assert.equal(sdk.nativeFile(root), realpath(join(root, "turing_sdk.node")))

    const nested = join(root, "nested")
    mkdirSync(join(nested, "build", "Release"), { recursive: true })
    writeFileSync(join(nested, "build", "Release", "turing_sdk.node"), "stub")
    assert.equal(sdk.nativeFile(nested), realpath(join(nested, "build", "Release", "turing_sdk.node")))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("isDomesticSdk also checks a root-level variant file", () => {
  const root = mkdtempSync(join(tmpdir(), "wb-turing-variant-"))
  try {
    writeFileSync(join(root, "turing-sdk-variant.json"), JSON.stringify({ variant: "domestic" }))
    assert.equal(sdk.isDomesticSdk(root), true)
    writeFileSync(join(root, "turing-sdk-variant.json"), JSON.stringify({ variant: "international" }))
    assert.equal(sdk.isDomesticSdk(root), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("resolveNodeBin prefers WORKBUDDY_NODE_BIN when it exists", () => {
  const prev = process.env.WORKBUDDY_NODE_BIN
  try {
    process.env.WORKBUDDY_NODE_BIN = process.execPath
    assert.equal(_test.resolveNodeBin(), process.execPath)
  } finally {
    if (prev === undefined) delete process.env.WORKBUDDY_NODE_BIN
    else process.env.WORKBUDDY_NODE_BIN = prev
  }
})

test("explicit WORKBUDDY_TURING_SDK_DIR with a native addon resolves", () => {
  const prev = process.env.WORKBUDDY_TURING_SDK_DIR
  const prevFile = process.env.WORKBUDDY_DEVICE_TOKEN_FILE
  const root = mkdtempSync(join(tmpdir(), "wb-turing-dir-"))
  try {
    delete process.env.WORKBUDDY_DEVICE_TOKEN_FILE
    mkdirSync(join(root, "build", "Release"), { recursive: true })
    writeFileSync(join(root, "build", "Release", "turing_sdk.node"), "stub")
    writeFileSync(join(root, "build", "Release", "turing-sdk-variant.json"), '{"variant":"domestic"}')
    writeFileSync(join(root, "index.js"), "module.exports = {}")
    process.env.WORKBUDDY_TURING_SDK_DIR = root
    assert.equal(realpath(_test.resolveSdkDir()), realpath(root))
    const status = getTuringStatus({ checkOnDisk: true })
    assert.equal(status.mode, "native")
    assert.equal(realpath(status.sdkDir), realpath(root))
    assert.equal(status.readyOnDisk, true)
  } finally {
    if (prevFile !== undefined) process.env.WORKBUDDY_DEVICE_TOKEN_FILE = prevFile
    if (prev === undefined) delete process.env.WORKBUDDY_TURING_SDK_DIR
    else process.env.WORKBUDDY_TURING_SDK_DIR = prev
    rmSync(root, { recursive: true, force: true })
  }
})

test("a domestic Release marker cannot override a conflicting or broken SDK root marker", t => {
  const dir = mkdtempSync(join(tmpdir(), "wb-variants-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const release = join(dir, "build", "Release")
  mkdirSync(release, { recursive: true })
  writeFileSync(join(release, "turing_sdk.node"), "stub")
  writeFileSync(join(release, "turing-sdk-variant.json"), JSON.stringify({ variant: "domestic" }))
  for (const contents of ['{"variant":"international"}', "{broken", "null"]) {
    writeFileSync(join(dir, "turing-sdk-variant.json"), contents)
    assert.equal(sdk.isDomesticSdk(dir), false)
    assert.equal(sdk.isDomesticSdk(release), false)
  }
})

test("the native Windows worker receives only its selected SDK and required environment", () => {
  const env = windowsWorkerEnv({ sdkDir: "selected", nativeFile: "verified-file" })
  assert.equal(env.TURING_NATIVE_FILE, "verified-file")
  assert.equal(env.TURING_SDK_DIR, "selected")
  for (const key of ["WORKBUDDY_APP_PATH", "WORKBUDDY_SDK_PATH", "NODE_OPTIONS", "NODE_PATH", "npm_lifecycle_event"]) {
    assert.equal(Object.hasOwn(env, key), false)
  }
})

test("WORKBUDDY_DEVICE_TOKEN_FILE accepts 30 KiB v3 tokens and rejects payloads above 64 KiB", () => {
  const root = mkdtempSync(join(tmpdir(), "wb-token-64k-"))
  try {
    const tok30k = "v3:" + "D".repeat(30 * 1024)
    const bare30k = join(root, "bare-30k.txt")
    writeFileSync(bare30k, tok30k + "\n")
    assert.deepEqual(_test.readTokenFile(bare30k), { token: tok30k, error: null, mtimeMs: statSync(bare30k).mtimeMs })

    const json30k = join(root, "json-30k.json")
    writeFileSync(json30k, JSON.stringify({ token: tok30k }))
    assert.deepEqual(_test.readTokenFile(json30k), { token: tok30k, error: null, mtimeMs: statSync(json30k).mtimeMs })

    const limit = 64 * 1024
    const exact = "v3:" + "E".repeat(limit - 3)
    const boundary = join(root, "boundary.txt")
    writeFileSync(boundary, exact)
    assert.deepEqual(_test.readTokenFile(boundary), { token: exact, error: null, mtimeMs: statSync(boundary).mtimeMs })
    writeFileSync(boundary, exact + "\n")
    assert.deepEqual(_test.readTokenFile(boundary), { token: "", error: "token-file-invalid-size" })
    writeFileSync(boundary, JSON.stringify({ token: tok30k + "\r\ninvalid" }))
    assert.deepEqual(_test.readTokenFile(boundary), { token: "", error: "token-file-malformed" })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("domestic OAuth sign-in and refresh calls attach X-Device-Token while workbuddy-ai stays exempt", async () => {
  const { _internal } = await import("../index.mjs")
  const prevFile = process.env.WORKBUDDY_DEVICE_TOKEN_FILE
  const prevFetch = globalThis.fetch
  const root = mkdtempSync(join(tmpdir(), "wb-auth-turing-"))
  const seen = []
  try {
    _test.resetCache()
    const fakeTok = "v3:" + "F".repeat(32 * 1024)
    const tokPath = join(root, "token.txt")
    writeFileSync(tokPath, fakeTok)
    process.env.WORKBUDDY_DEVICE_TOKEN_FILE = tokPath

    let pending = true
    let enterpriseId
    globalThis.fetch = async (url, init = {}) => {
      const h = new Headers(init.headers)
      seen.push({ url: String(url), deviceToken: h.get("X-Device-Token"), enterpriseId: h.get("X-Enterprise-Id"), redirect: init.redirect })
      if (String(url).includes("/v2/plugin/auth/state")) {
        writeFileSync(tokPath, "invalid after the first read")
        return new Response(JSON.stringify({ code: 0, data: { state: "st-1", authUrl: "https://www.workbuddy.cn/login" } }), { status: 200 })
      }
      if (String(url).includes("/v2/plugin/auth/token/refresh")) {
        return new Response(JSON.stringify({ code: 0, data: { accessToken: "at-new", refreshToken: "rt-new", expiresIn: 3600 } }), { status: 200 })
      }
      if (String(url).includes("/v2/plugin/auth/token")) {
        if (pending) {
          pending = false
          return Response.json({ code: 11217 })
        }
        return new Response(JSON.stringify({ code: 0, data: { accessToken: "at-1", refreshToken: "rt-1", domain: "www.workbuddy.cn", enterpriseId } }), { status: 200 })
      }
      if (String(url).includes("/v2/plugin/login/account")) {
        return new Response(JSON.stringify({ code: 0, data: { uid: "u-1", nickname: "alice", type: "personal", enterpriseId, enterpriseName: "Test team" } }), { status: 200 })
      }
      return new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 })
    }

    // Domestic OAuth sign-in flow (/auth/state, /auth/token, /login/account)
    const flowCn = await _internal.browserSignIn(_internal.SITES.workbuddy)
    const resCn = await flowCn.callback()
    assert.equal(resCn.type, "success")

    // Domestic refresh flow (/auth/token/refresh)
    const refreshedCn = await _internal.spend(
      _internal.SITES.workbuddy,
      { access: "at-1", refresh: "rt-1", uid: "u-1", domain: "www.workbuddy.cn" },
      async () => {},
      "test-cn-refresh-key",
    )
    assert.equal(refreshedCn.access, "at-new")

    const cnCalls = seen.filter((x) => x.url.includes("copilot.tencent.com"))
    assert.equal(cnCalls.length, 5)
    for (const c of cnCalls) {
      assert.equal(c.deviceToken, fakeTok, `expected X-Device-Token on ${c.url}`)
      assert.equal(c.redirect, "error")
    }

    // International workbuddy-ai must remain untouched on both sign-in and refresh
    const beforeAi = seen.length
    const flowAi = await _internal.browserSignIn(_internal.SITES["workbuddy-ai"])
    const resAi = await flowAi.callback()
    assert.equal(resAi.type, "success")
    await _internal.spend(
      _internal.SITES["workbuddy-ai"],
      { access: "at-ai", refresh: "rt-ai", uid: "u-2", domain: "www.workbuddy.ai" },
      async () => {},
      "test-ai-refresh-key",
    )
    const aiCalls = seen.slice(beforeAi)
    assert.equal(aiCalls.length, 4)
    for (const c of aiCalls) {
      assert.equal(c.deviceToken, null, `workbuddy-ai must not send X-Device-Token on ${c.url}`)
      assert.equal(c.redirect, undefined)
    }

    for (const account of [
      { domain: "team.sso.copilot.tencent.com" },
      { domain: "tencent.sso.copilot.tencent.com" },
      { domain: "www.workbuddy.cn", source: "key" },
      { domain: "www.workbuddy.cn", enterpriseId: "org-public" },
      { enterpriseId: "org-default" },
    ]) {
      const key = account.enterpriseId ?? account.domain
      await _internal.spend(_internal.SITES.workbuddy, { ...account, refresh: "dummy" }, undefined, key)
      assert.equal(seen.at(-1).deviceToken !== null, false, `unexpected device token for ${key}`)
      assert.equal(seen.at(-1).enterpriseId, account.enterpriseId ?? null)
      assert.equal(seen.at(-1).redirect, undefined)
    }

    await _internal.call(_internal.SITES.workbuddy, "GET", "/v2/plugin/login/account", { "x-EnTeRpRiSe-Id": "org-header" })
    assert.equal(seen.at(-1).deviceToken !== null, false)
    assert.equal(seen.at(-1).enterpriseId, "org-header")
    assert.equal(seen.at(-1).redirect, undefined)

    enterpriseId = "org-at-sign-in"
    const beforeEnterprise = seen.length
    const enterpriseFlow = await _internal.browserSignIn(_internal.SITES.workbuddy)
    const signedIn = await enterpriseFlow.callback()
    assert.equal(signedIn.enterpriseId, enterpriseId)
    const enterpriseCalls = seen.slice(beforeEnterprise)
    assert.deepEqual(enterpriseCalls.map(call => new URL(call.url).pathname), [
      "/v2/plugin/auth/state", "/v2/plugin/auth/token", "/v2/plugin/login/account",
    ])
    assert.deepEqual(enterpriseCalls.map(call => call.deviceToken !== null), [true, true, false])
    assert.deepEqual(enterpriseCalls.map(call => call.redirect), ["error", "error", undefined])
  } finally {
    globalThis.fetch = prevFetch
    _test.resetCache()
    if (prevFile === undefined) delete process.env.WORKBUDDY_DEVICE_TOKEN_FILE
    else process.env.WORKBUDDY_DEVICE_TOKEN_FILE = prevFile
    rmSync(root, { recursive: true, force: true })
  }
})

test("OAuth without a device token fails closed by default, with explicit opt-outs", async (t) => {
  const { _internal: { call, SITES } } = await import("../index.mjs")
  const root = mkdtempSync(join(tmpdir(), "wb-no-sdk-"))
  setTestEnv(t, {
    WORKBUDDY_DEVICE_TOKEN_FILE: join(root, "missing"),
    MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1",
    MAGPIE_WORKBUDDY_FAIL_OPEN: "0",
  })
  _test.resetCache()
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ data: { ready: true } }))
  const path = "/v2/plugin/auth/state"
  const stop = new Error("sign-in cancelled")
  await assert.rejects(call(SITES.workbuddy, "POST", path, {}, {}, AbortSignal.abort(stop)), stop)
  assert.equal(getTuringStatus().lastError, null)
  assert.equal(fetchMock.mock.callCount(), 0)
  await assert.rejects(call(SITES.workbuddy, "POST", path), error => {
    assert.ok(error instanceof TuringTokenUnavailableError)
    assert.equal(error.code, "turing_token_unavailable")
    assert.equal(error.status, 503)
    assert.equal(error.reason, "token-file-missing")
    assert.match(error.message, /bash install\.sh.*npm run setup-shim.*install\.ps1.*npm run test:live/)
    return true
  })
  assert.equal(fetchMock.mock.callCount(), 0)
  process.env.MAGPIE_WORKBUDDY_FAIL_OPEN = "yes"
  assert.deepEqual(await call(SITES.workbuddy, "POST", path, { "X-Machine-ID": "original" }), { ready: true })
  process.env.MAGPIE_WORKBUDDY_FAIL_OPEN = "0"
  process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN = "off"
  assert.deepEqual(await call(SITES.workbuddy, "POST", path, { "X-Machine-ID": "original" }), { ready: true })
  assert.equal(fetchMock.mock.callCount(), 2)
  for (const { arguments: [, request] } of fetchMock.mock.calls) {
    const sent = new Headers(request.headers)
    assert.equal(sent.get("X-Machine-ID"), "original")
    assert.equal(sent.has("X-Device-Token"), false)
    assert.equal(request.redirect, undefined)
  }
})

test("CN chat, speech, usage, models and refresh stop before fetch and keep the sign-in", async (t) => {
  const { WorkBuddyAuthPlugin, _internal: { liveModels, refusedSignIn, SITES, signInGone } } = await import("../index.mjs")
  const root = mkdtempSync(join(tmpdir(), "wb-guard-"))
  const tokenFile = join(root, "device-token")
  writeFileSync(tokenFile, "invalid-device-token-fixture")
  setTestEnv(t, {
    WORKBUDDY_DEVICE_TOKEN_FILE: tokenFile,
    MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1",
    MAGPIE_WORKBUDDY_FAIL_OPEN: "0",
  })
  _test.resetCache()
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })
  const outbound = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected outbound fetch") })
  const save = t.mock.fn()
  const plugin = await WorkBuddyAuthPlugin({ client: { auth: { set: save } } })
  const account = { type: "oauth", access: "fixture-access", refresh: "fixture-refresh", uid: "fixture-uid", domain: "www.workbuddy.cn", expires: Date.now() + 3600_000 }
  const readAuth = async () => account
  const loader = await plugin.auth.loader(readAuth)
  const errorShape = async (url, body) => {
    const res = await loader.fetch(url, { method: "POST", body: JSON.stringify(body) })
    assert.equal(res.status, 503)
    assert.equal(res.headers.get("X-Magpie-Sign-In"), "kept")
    const { error } = await res.json()
    assert.equal(error.type, "turing_token_unavailable")
    assert.equal(error.code, error.type)
    assert.match(error.message, /token-file-malformed.*npm run setup-shim/)
    assert.doesNotMatch(error.message, /invalid-device-token-fixture|fixture-refresh|fixture-uid/)
  }
  const chat = "https://www.workbuddy.cn/v2/chat/completions"
  const body = { model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "hello" }] }
  await errorShape(chat, body)
  await errorShape(chat, { ...body, reasoning_effort: "low" })
  await errorShape("https://www.workbuddy.cn/v1/audio/speech", { input: "hello" })
  assert.deepEqual(await plugin.auth.usage(readAuth), {
    error: new TuringTokenUnavailableError("token-file-malformed").message, signIn: "kept",
  })
  await assert.rejects(liveModels(SITES.workbuddy, account), error => {
    assert.ok(error instanceof TuringTokenUnavailableError)
    assert.equal(signInGone(error), false)
    return true
  })
  account.expires = Date.now() - 1
  await errorShape(chat, body)
  await assert.rejects(plugin.auth.refresh(account), { code: "turing_token_unavailable", status: 503 })
  assert.equal(refusedSignIn(SITES.workbuddy, account), undefined)
  assert.equal(outbound.mock.callCount(), 0)
  assert.equal(save.mock.callCount(), 0)
})

test("caller tenant and enterprise headers cannot change a saved personal account's device-token scope", async t => {
  const { WorkBuddyAuthPlugin, _internal: { SITES } } = await import("../index.mjs")
  const root = mkdtempSync(join(tmpdir(), "wb-personal-scope-"))
  const tokenFile = join(root, "token")
  const token = "v3:" + "T".repeat(1100)
  setTestEnv(t, { WORKBUDDY_DEVICE_TOKEN_FILE: tokenFile, MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1", MAGPIE_WORKBUDDY_FAIL_OPEN: "0" })
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })

  const account = { type: "oauth", source: "oauth", uid: "personal-fixture", domain: "www.workbuddy.cn",
    access: "fixture-access", refresh: "fixture-refresh", expires: Date.now() + 3600_000 }
  const plugin = await WorkBuddyAuthPlugin({ client: {} })
  const loader = await plugin.auth.loader(async () => account)
  const url = SITES.workbuddy.endpoint + "/v2/chat/completions"
  const body = JSON.stringify({ model: "deepseek-v4.1-flash", reasoning_effort: "low", messages: [{ role: "user", content: "fixture" }] })
  const init = { method: "POST", body }
  const sends = [
    () => loader.fetch(url, { ...init, headers: { "X-Tenant-ID": "fixture-stale-tenant" } }),
    () => loader.fetch(new Request(url, { ...init, headers: { "X-Enterprise-ID": "fixture-stale-enterprise" } })),
  ]

  await t.test("missing device token returns 503 before either request is sent", async sub => {
    _test.resetCache()
    const outbound = sub.mock.method(globalThis, "fetch", async () => new Response("fixture reply", { status: 418 }))
    for (const send of sends) {
      const response = await send()
      assert.equal(response.status, 503)
      assert.equal(response.headers.get("x-magpie-sign-in"), "kept")
      assert.equal((await response.json()).error.code, "turing_token_unavailable")
    }
    assert.equal(outbound.mock.callCount(), 0)
  })

  await t.test("valid device token is attached and both stale scope headers are stripped", async sub => {
    writeFileSync(tokenFile, token)
    _test.resetCache()
    const outbound = sub.mock.method(globalThis, "fetch", async () => new Response("fixture reply", { status: 418 }))
    for (const send of sends) assert.equal((await send()).status, 418)
    assert.equal(outbound.mock.callCount(), sends.length)
    for (const { arguments: [, request] } of outbound.mock.calls) {
      const headers = new Headers(request.headers)
      assert.equal(headers.get("x-device-token") === token, true)
      assert.equal(headers.has("x-tenant-id"), false)
      assert.equal(headers.has("x-enterprise-id"), false)
    }
  })
})

test("enterprise and iOA OAuth keep all five routes and never get the personal device header", async t => {
  const { WorkBuddyAuthPlugin, _internal: { liveModels, SITES } } = await import("../index.mjs")
  const root = mkdtempSync(join(tmpdir(), "wb-enterprise-isolation-"))
  const tokenFile = join(root, "token")
  const site = SITES.workbuddy
  const chatPath = "/v2/chat/completions"
  const speechPath = "/v1/audio/speech"
  const usagePath = "/billing/meter/get-user-resource-summary"
  const refreshPath = "/v2/plugin/auth/token/refresh"
  const cases = [
    { domain: "review-fixture.sso.codebuddy.cn", enterpriseId: "fixture-team", host: "review-fixture.sso.codebuddy.cn" },
    { domain: "team.sso.copilot.tencent.com", host: "team.sso.copilot.tencent.com" },
    { domain: "www.workbuddy.cn", enterpriseId: "fixture-team", host: "copilot.tencent.com" },
    { domain: "tencent.sso.codebuddy.cn", host: "copilot.tencent.com" },
    { domain: "tencent.sso.copilot.tencent.com", host: "copilot.tencent.com" },
  ]
  setTestEnv(t, { WORKBUDDY_DEVICE_TOKEN_FILE: tokenFile, MAGPIE_WORKBUDDY_DEVICE_TOKEN: "1", MAGPIE_WORKBUDDY_FAIL_OPEN: "0" })
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })

  for (const tokenAvailable of [false, true]) {
    await t.test(tokenAvailable ? "valid personal token" : "missing personal token", async sub => {
      if (tokenAvailable) writeFileSync(tokenFile, "v3:" + "A".repeat(1100))
      _test.resetCache()
      const calls = []
      sub.mock.method(globalThis, "fetch", async (url, init = {}) => {
        const { host, pathname } = new URL(url)
        const headers = new Headers(init.headers)
        calls.push({ host, pathname, hasDeviceToken: headers.has("x-device-token"),
          enterpriseId: headers.get("x-enterprise-id"), tenantId: headers.get("x-tenant-id") })
        if (pathname === refreshPath) return Response.json({ data: { accessToken: "fixture-renewed" } })
        if (pathname === "/v3/config") return Response.json({ data: { models: [] } })
        return new Response("fixture reply", { status: 418 })
      })
      const plugin = await WorkBuddyAuthPlugin({ client: {} })
      for (const { host, ...scope } of cases) {
        calls.length = 0
        const account = { type: "oauth", access: "fixture-access", refresh: `fixture-${scope.domain}-${tokenAvailable}`,
          uid: scope.domain, expires: Date.now() + 3600_000, ...scope }
        const readAuth = async () => account
        const loader = await plugin.auth.loader(readAuth)
        const send = (path, body) => loader.fetch(site.endpoint + path, { method: "POST", body: JSON.stringify(body),
          headers: { "X-Enterprise-ID": "fixture-stale-enterprise", "X-Tenant-ID": "fixture-stale-tenant" } })
        assert.equal((await send(chatPath, { model: "deepseek-v4.1-flash", reasoning_effort: "low", messages: [{ role: "user", content: "fixture" }] })).status, 418)
        await send(speechPath, { input: "fixture" })
        assert.equal((await plugin.auth.usage(readAuth)).signIn, "kept")
        await liveModels(site, account)
        assert.equal((await plugin.auth.refresh(account)).access, "fixture-renewed")
        for (const pathname of [chatPath, "/agenttool/v1/tts", usagePath, "/v3/config", refreshPath]) {
          assert.ok(calls.some(call => call.pathname === pathname && call.host === host), `${scope.domain}: ${pathname}`)
        }
        assert.deepEqual(calls.filter(call => call.hasDeviceToken), [])
        const expectedScope = scope.enterpriseId ?? null
        assert.ok(calls.every(call => call.enterpriseId === expectedScope && call.tenantId === expectedScope), scope.domain)
      }
      assert.equal(getTuringStatus().lastError, null)
    })
  }
})

test("OAuth cancellation detaches one waiter from the shared worker and stdout rejects excess bytes", async (t) => {
  const { _internal: { call, SITES } } = await import("../index.mjs")
  const root = mkdtempSync(join(tmpdir(), "wb-auth-worker-"))
  const changes = {
    WORKBUDDY_TURING_SDK_DIR: root,
    WORKBUDDY_NODE_BIN: process.execPath,
    WORKBUDDY_DEVICE_TOKEN_FILE: undefined,
  }
  setTestEnv(t, changes)
  _test.resetCache()
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })
  const release = join(root, "build", "Release")
  mkdirSync(release, { recursive: true })
  writeFileSync(join(release, "turing_sdk.node"), "test fixture")
  writeFileSync(join(release, "turing-sdk-variant.json"), '{"variant":"domestic"}')
  writeFileSync(join(root, "package.json"), '{"type":"commonjs"}')
  const fakeToken = "v3:" + "G".repeat(30 * 1024)
  const runs = join(root, "runs")
  writeFileSync(join(root, "index.js"), `
    const fs = require('node:fs')
    module.exports.fetchDeviceToken = async () => {
      fs.appendFileSync(${JSON.stringify(runs)}, ${JSON.stringify("started\n")})
      await new Promise(resolve => setTimeout(resolve, 150))
      return ${JSON.stringify(fakeToken)}
    }
  `)

  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ data: {} }))
  const path = "/v2/plugin/auth/token"
  const cancel = new AbortController()
  const stopped = call(SITES.workbuddy, "GET", path, {}, undefined, cancel.signal)
  const live = call(SITES.workbuddy, "GET", path)
  const rejected = assert.rejects(stopped, { name: "AbortError" })
  cancel.abort()
  await rejected
  assert.equal(fetchMock.mock.callCount(), 0)
  await live
  await call(SITES.workbuddy, "GET", path)
  assert.equal(readFileSync(runs, "utf8"), "started\n")
  for (const record of fetchMock.mock.calls) {
    assert.equal(new Headers(record.arguments[1].headers).get("X-Device-Token"), fakeToken)
  }

  _test.resetCache()
  writeFileSync(join(root, "index.js"), `module.exports.fetchDeviceToken = () => 'v3:' + 'G'.repeat(${128 * 1024})`)
  await assert.rejects(call(SITES.workbuddy, "GET", path), { code: "turing_token_unavailable", reason: "worker-output-too-large" })
  assert.equal(getTuringStatus().lastError, "worker-output-too-large")
  assert.equal(fetchMock.mock.callCount(), 2)
})

test("macOS setup replaces an SDK symlink and explicit shim discovery requires its pump", { skip: process.platform !== "darwin" }, async t => {
  const root = realpath(mkdtempSync(join(tmpdir(), "wb-standalone-sdk-")))
  const app = join(root, "WorkBuddy.app")
  const shim = join(root, "shim")
  const sdkDir = join(app, "Contents", "Resources", "app.asar.unpacked", "native", "turing-sdk")
  const release = join(sdkDir, "build", "Release")
  mkdirSync(release, { recursive: true })
  mkdirSync(shim)
  symlinkSync(sdkDir, join(shim, "sdk"))
  const token = "v3:" + "T".repeat(1100)
  writeFileSync(join(sdkDir, "index.js"), `module.exports = {
    isSupported: () => true,
    configure: () => {},
    fetchDeviceToken: async () => '${token}',
  }\n`)
  writeFileSync(join(release, "turing_sdk.node"), "isolated test fixture", { mode: 0o755 })
  writeFileSync(join(release, "turing-sdk-variant.json"), '{"variant":"domestic"}')
  t.after(() => {
    _test.resetCache()
    rmSync(root, { recursive: true, force: true })
  })

  setTestEnv(t, {
    WORKBUDDY_TURING_SHIM_DIR: shim,
    WORKBUDDY_TURING_SDK_DIR: "",
    WORKBUDDY_DEVICE_TOKEN_FILE: "",
    WORKBUDDY_APP_PATH: app,
  })
  _test.resetCache()
  const script = fileURLToPath(new URL("../scripts/setup-shim.sh", import.meta.url))
  const run = spawnSync("bash", [script], { encoding: "utf8", timeout: 20_000 })
  assert.ifError(run.error)
  assert.equal(run.status, 0, run.stderr)
  assert.equal(lstatSync(join(shim, "sdk")).isDirectory(), true)
  rmSync(app, { recursive: true })
  assert.equal(_test.resolveSdkDir(), shim)
  assert.equal(_test.isDomesticSdk(shim), true)
  assert.equal(getTuringStatus({ checkOnDisk: true }).onDiskError, null)

  process.env.WORKBUDDY_TURING_SDK_DIR = shim
  await t.test("complete explicit shim is ready and acquires", async () => {
    assert.equal(getTuringStatus({ checkOnDisk: true }).readyOnDisk, true)
    const acquired = await getTuringToken()
    assert.equal(acquired === token, true, getTuringStatus().lastError ?? "unexpected fixture token")
  })
  await t.test("explicit shim without cfpump stops before runtime loading", async () => {
    rmSync(join(shim, "cfpump.node"))
    _test.resetCache()
    assert.equal(_test.resolveSdkDir(), "")
    assert.equal(getTuringStatus({ checkOnDisk: true }).readyOnDisk, false)
    await assert.rejects(attachTuringToken({ ai: false }, new Headers(), { source: "oauth" }), {
      code: "turing_token_unavailable", status: 503, reason: "sdk-missing",
    })
  })
})
