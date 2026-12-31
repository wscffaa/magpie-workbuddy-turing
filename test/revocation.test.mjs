import test from "node:test"
import assert from "node:assert/strict"

process.env.NODE_ENV = "test"
const { _internal, WorkBuddyAuthPlugin, WorkBuddyAIAuthPlugin } = await import("../index.mjs")

const site = _internal.SITES.workbuddy
const ai = _internal.SITES["workbuddy-ai"]

function account(uid, access, refresh, expires = Date.now() + 3600_000) {
  return { type: "oauth", source: "oauth", uid, domain: "www.workbuddy.ai", access, refresh, expires }
}

function revoked(refresh, extra = "") {
  return new Response(JSON.stringify({
    code: 12153,
    msg: `refresh token revoked ${refresh} ${extra}`,
  }), { status: 401 })
}

test("call and refusedSignIn expose only safe revocation fields", async t => {
  const a = account("redaction-a", "fixture-access-redaction", "fixture-refresh-redaction")
  const secretPath = "/private/fixture/request-path"
  const raw = `invalid_grant ${a.access} ${a.refresh} ${secretPath} identity-fixture`
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ code: 12153, msg: raw }), { status: 401 }))

  await assert.rejects(
    _internal.call(ai, "POST", "/v2/plugin/auth/token/refresh", {}, {}, undefined, a),
    error => {
      assert.equal(error.code, 12153)
      assert.equal(error.status, 401)
      assert.match(error.message, /refresh token revoked/)
      assert.doesNotMatch(error.message, /fixture-access-redaction|fixture-refresh-redaction|fixture\/request-path|identity-fixture/)
      return true
    },
  )

  const plugin = await WorkBuddyAIAuthPlugin({})
  await assert.rejects(plugin.auth.refresh(a), error => {
    assert.equal(error.signIn, "expired")
    assert.doesNotMatch(error.message, /fixture-access-redaction|fixture-refresh-redaction|fixture\/request-path|identity-fixture/)
    return true
  })
  const status = _internal.refusedSignIn(ai, a)
  assert.match(status, /refresh token revoked/)
  assert.doesNotMatch(status, /fixture-access-redaction|fixture-refresh-redaction|fixture\/request-path|identity-fixture/)
  assert.equal(fetchMock.mock.callCount(), 2)

  const usageAccount = account("redaction-usage", "fixture-access-usage", "fixture-refresh-usage")
  const usage = await plugin.auth.usage(async () => usageAccount)
  assert.doesNotMatch(usage.error, /fixture-access-usage|fixture-refresh-usage|fixture\/request-path|identity-fixture/)
})

test("same-refresh concurrent revocation isolates authorization state", async t => {
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    return revoked("fixture-refresh-shared")
  })
  const plugin = await WorkBuddyAIAuthPlugin({})
  const a = account("same-refresh-a", "fixture-access-a", "fixture-refresh-shared")
  const b = account("same-refresh-b", "fixture-access-b", "fixture-refresh-shared")
  const results = await Promise.allSettled([plugin.auth.refresh(a), plugin.auth.refresh(b)])

  assert.equal(calls, 1)
  assert.equal(results.every(result => result.status === "rejected"), true)
  assert.equal(results.every(result => result.reason.signIn === "expired"), true)
  assert.match(_internal.refusedSignIn(ai, a), /refresh token revoked/)
  assert.match(_internal.refusedSignIn(ai, b), /refresh token revoked/)
})

test("lock callback that never runs does not spend the refresh token", async t => {
  const calls = []
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(new URL(url).pathname)
    return new Response("ok", { status: 200 })
  })
  const plugin = await WorkBuddyAIAuthPlugin({ client: { auth: { lock: async () => {} } } })
  const a = account("lock-fallback", "fixture-access-lock", "fixture-refresh-lock", Date.now() - 1)
  const loader = await plugin.auth.loader(async () => a)
  const response = await loader.fetch(`${ai.endpoint}/v2/chat/completions`, {
    method: "POST",
    body: JSON.stringify({ model: "default-model", messages: [{ role: "user", content: "fixture" }] }),
  })

  assert.equal(response.status, 200)
  assert.deepEqual(calls, ["/v3/config", "/v2/chat/completions"])
  assert.equal(calls.includes("/v2/plugin/auth/token/refresh"), false)
})

test("rate limits and network failures stay non-permanent and redact details", async t => {
  const limited = account("rate-limit", "fixture-access-rate", "fixture-refresh-rate")
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ code: 429, msg: "invalid_grant slow down fixture-refresh-rate" }), { status: 429 }))
  const plugin = await WorkBuddyAIAuthPlugin({})
  await assert.rejects(plugin.auth.refresh(limited), error => {
    assert.equal(error.signIn, undefined)
    assert.match(error.message, /rate limited/)
    assert.doesNotMatch(error.message, /fixture-refresh-rate/)
    return true
  })
  assert.equal(_internal.refusedSignIn(ai, limited), undefined)

  const network = account("network", "fixture-access-network", "fixture-refresh-network")
  t.mock.method(globalThis, "fetch", async () => { throw new Error("private path fixture-refresh-network") })
  await assert.rejects(plugin.auth.refresh(network), error => {
    assert.doesNotMatch(error.message, /private path|fixture-refresh-network/)
    assert.match(error.message, /network error/)
    return true
  })
  assert.equal(_internal.refusedSignIn(ai, network), undefined)
})

test("domestic 12153 classification still receives device-token injection", async t => {
  const a = account("domestic-classification", "fixture-access-cn", "fixture-refresh-cn")
  a.domain = "www.workbuddy.cn"
  const headers = []
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    headers.push(new Headers(init.headers))
    return revoked(a.refresh)
  })
  const originalFile = process.env.WORKBUDDY_DEVICE_TOKEN_FILE
  process.env.WORKBUDDY_DEVICE_TOKEN_FILE = ""
  t.after(() => {
    if (originalFile === undefined) delete process.env.WORKBUDDY_DEVICE_TOKEN_FILE
    else process.env.WORKBUDDY_DEVICE_TOKEN_FILE = originalFile
  })
  await assert.rejects(_internal.call(site, "POST", "/v2/plugin/auth/token/refresh", {}, {}, undefined, { ...a, source: "key" }), error => {
    assert.equal(error.code, 12153)
    assert.equal(error.status, 401)
    return true
  })
  assert.equal(headers.length, 1)
  assert.equal(headers[0].has("X-Device-Token"), false)
})
