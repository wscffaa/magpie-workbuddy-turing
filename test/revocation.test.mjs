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

function sameStored(a, b) {
  return !!a && !!b && a.access === b.access && a.refresh === b.refresh && a.uid === b.uid
}

function lockedClient(state) {
  let depth = 0
  let maxDepth = 0
  const client = { auth: {
    lock: async (_opts, fn) => {
      if (depth) throw new Error("non-reentrant lock")
      depth++
      maxDepth = Math.max(maxDepth, depth)
      try { return await fn(state.value) } finally { depth-- }
    },
  } }
  return { client, maxDepth: () => maxDepth }
}

async function hostRefresh(plugin, client, site, state, { switchAfter = null, switchOnError = null, skipHook = false } = {}) {
  let fields
  let discarded = false
  let suppressed = false
  await client.auth.lock({ path: { id: site.id } }, async held => {
    if (skipHook) return
    try {
      fields = await plugin.auth.refresh(held)
    } catch (error) {
      if (switchOnError) state.value = switchOnError
      if (sameStored(state.value, held)) throw error
      suppressed = true
      return
    }
    if (switchAfter) state.value = switchAfter
    if (fields && sameStored(state.value, held)) state.value = { ...state.value, ...fields }
    else if (fields) discarded = true
  })
  return { fields, discarded, suppressed }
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

test("seven same-refresh authorizations keep refusal state isolated", async t => {
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    return revoked("fixture-refresh-seven")
  })
  const plugin = await WorkBuddyAIAuthPlugin({})
  const accounts = Array.from({ length: 7 }, (_, i) => account(`same-refresh-seven-${i}`, `fixture-access-seven-${i}`, "fixture-refresh-seven"))
  const results = await Promise.allSettled(accounts.map(a => plugin.auth.refresh(a)))

  assert.equal(calls, 1)
  assert.equal(results.every(result => result.status === "rejected" && result.reason.signIn === "expired"), true)
  for (const a of accounts) assert.match(_internal.refusedSignIn(ai, a), /refresh token revoked/)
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

test("loader turns a logout during refresh into a controlled kept sign-out response", async t => {
  const state = { value: account("loader-logout", "fixture-loader-logout-access", "fixture-loader-logout-refresh", Date.now() - 1) }
  let started
  const refreshing = new Promise(resolve => { started = resolve })
  let release
  const held = new Promise(resolve => { release = resolve })
  const calls = []
  t.mock.method(globalThis, "fetch", async url => {
    const path = new URL(url).pathname
    calls.push(path)
    if (path === "/v2/plugin/auth/token/refresh") {
      started()
      await held
      return Response.json({ data: { accessToken: "fixture-loader-logout-new-access", refreshToken: "fixture-loader-logout-new-refresh", expiresIn: 3600 } })
    }
    return new Response("unexpected chat", { status: 500 })
  })
  const { client, maxDepth } = lockedClient(state)
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const loader = await plugin.auth.loader(async () => state.value)
  const request = loader.fetch(ai.endpoint + "/v2/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "fixture-model", messages: [{ role: "user", content: "fixture" }] }),
  })
  await refreshing
  state.value = undefined
  release()
  const response = await request

  assert.equal(response.status, 401)
  assert.equal(response.headers.get("X-Magpie-Sign-In"), "kept")
  assert.deepEqual(calls, ["/v2/plugin/auth/token/refresh"])
  assert.equal(maxDepth(), 1)
})

test("a late refresh cannot overwrite a reauthorized account or return its old token", async t => {
  let stored = account("stale-old", "fixture-old-access", "fixture-old-refresh", Date.now() - 1)
  const reauthorized = account("stale-new", "fixture-new-access", "fixture-new-refresh", Date.now() + 3600_000)
  const refreshReplies = [
    { accessToken: "fixture-old-renewed-access", refreshToken: "fixture-old-renewed-refresh", expiresIn: 3600 },
    { accessToken: "fixture-new-access-2", refreshToken: "fixture-new-refresh-2", expiresIn: 3600 },
    { accessToken: "fixture-new-access-3", refreshToken: "fixture-new-refresh-3", expiresIn: 3600 },
  ]
  const refreshTokens = []
  let started
  const refreshing = new Promise(resolve => { started = resolve })
  let release
  const held = new Promise(resolve => { release = resolve })
  let first = true
  const saves = []
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const path = new URL(url).pathname
    if (path === "/v2/plugin/auth/token/refresh") {
      refreshTokens.push(new Headers(init.headers).get("X-Refresh-Token"))
      if (first) {
        first = false
        started()
        await held
      }
      return Response.json({ data: refreshReplies.shift() })
    }
    return new Response("ok", { status: 200 })
  })
  const client = {
    auth: {
      lock: async (_opts, fn) => fn(stored),
      set: async ({ body }) => {
        if (stored.access !== "fixture-old-access" || stored.refresh !== "fixture-old-refresh") return { data: true }
        saves.push(body)
        stored = body
        return { data: true }
      },
    },
  }
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const loader = await plugin.auth.loader(async () => stored)
  const request = loader.fetch(ai.endpoint + "/v2/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "fixture-model", messages: [{ role: "user", content: "fixture" }] }),
  })
  await refreshing
  stored = reauthorized
  release()
  const response = await request

  assert.equal(response.status, 200)
  assert.equal(stored.access, reauthorized.access)
  assert.equal(stored.refresh, reauthorized.refresh)
  assert.equal(saves.length, 0)
  assert.deepEqual(refreshTokens, ["fixture-old-refresh"])

  const second = await plugin.auth.refresh({ ...stored, expires: Date.now() - 1 })
  stored = { ...stored, ...second, expires: Date.now() - 1 }
  const third = await plugin.auth.refresh(stored)
  assert.equal(second.access, "fixture-new-access-2")
  assert.equal(third.access, "fixture-new-access-3")
  assert.equal(stored.access, "fixture-new-access-2")
  assert.deepEqual(refreshTokens, ["fixture-old-refresh", "fixture-new-refresh", "fixture-new-refresh-2"])
  assert.doesNotMatch(JSON.stringify({ second, third }), /fixture-old-(access|refresh)/)
})

test("a late revoked response does not mark the reauthorized session", async t => {
  const old = account("late-revoked-old", "fixture-late-revoked-old-access", "fixture-late-revoked-old-refresh", Date.now() - 1)
  const reauthorized = account("late-revoked-new", "fixture-late-revoked-new-access", "fixture-late-revoked-new-refresh", Date.now() + 3600_000)
  let stored = old
  let started
  const refreshing = new Promise(resolve => { started = resolve })
  let release
  const held = new Promise(resolve => { release = resolve })
  t.mock.method(globalThis, "fetch", async url => {
    const path = new URL(url).pathname
    if (path === "/v2/plugin/auth/token/refresh") {
      started()
      await held
      return revoked(old.refresh)
    }
    return new Response("ok", { status: 200 })
  })
  const plugin = await WorkBuddyAIAuthPlugin({ client: { auth: { lock: async (_opts, fn) => fn(stored) } } })
  const loader = await plugin.auth.loader(async () => stored)
  const request = loader.fetch(ai.endpoint + "/v2/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "fixture-model", messages: [{ role: "user", content: "fixture" }] }),
  })
  await refreshing
  stored = reauthorized
  release()
  assert.equal((await request).status, 200)
  assert.equal(_internal.refusedSignIn(ai, old), undefined)
  assert.equal(_internal.refusedSignIn(ai, reauthorized), undefined)
})

test("host conditional auth.refresh write rejects switch after hook return and does not reenter lock", async t => {
  const old = account("host-old", "fixture-host-old-access", "fixture-host-old-refresh", Date.now() - 1)
  const replacement = account("host-new", "fixture-host-new-access", "fixture-host-new-refresh", Date.now() + 3600_000)
  const state = { value: old }
  let calls = 0
  t.mock.method(globalThis, "fetch", async url => {
    if (new URL(url).pathname === "/v2/plugin/auth/token/refresh") {
      calls++
      return Response.json({ data: { accessToken: "fixture-host-rotated-access", refreshToken: "fixture-host-rotated-refresh", expiresIn: 3600 } })
    }
    return new Response("ok", { status: 200 })
  })
  const { client, maxDepth } = lockedClient(state)
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const late = await hostRefresh(plugin, client, ai, state, { switchAfter: replacement })

  assert.equal(calls, 1)
  assert.equal(late.discarded, true)
  assert.equal(state.value.access, replacement.access)
  assert.equal(state.value.refresh, replacement.refresh)
  assert.equal(maxDepth(), 1)
})

test("host conditional auth.refresh write skips a changed account before hook and suppresses late revocation", async t => {
  const old = account("host-before-old", "fixture-before-old-access", "fixture-before-old-refresh", Date.now() - 1)
  const replacement = account("host-before-new", "fixture-before-new-access", "fixture-before-new-refresh", Date.now() + 3600_000)
  const state = { value: replacement }
  let calls = 0
  t.mock.method(globalThis, "fetch", async url => {
    if (new URL(url).pathname === "/v2/plugin/auth/token/refresh") {
      calls++
      return revoked(old.refresh)
    }
    return new Response("ok", { status: 200 })
  })
  const { client, maxDepth } = lockedClient(state)
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const before = await hostRefresh(plugin, client, ai, state, { skipHook: true })
  assert.equal(calls, 0)
  assert.equal(before.fields, undefined)
  assert.equal(before.discarded, false)

  state.value = old
  const late = await hostRefresh(plugin, client, ai, state, { switchOnError: replacement })
  assert.equal(calls, 1)
  assert.equal(late.suppressed, true)
  assert.equal(_internal.refusedSignIn(ai, replacement), undefined)
  assert.equal(state.value.refresh, replacement.refresh)
  assert.equal(maxDepth(), 1)
})

test("host auth.refresh saves a normal rotation and can rotate the replacement twice", async t => {
  const state = { value: account("host-normal", "fixture-host-normal-access", "fixture-host-normal-refresh", Date.now() - 1) }
  const replies = [
    { accessToken: "fixture-host-normal-access-1", refreshToken: "fixture-host-normal-refresh-1", expiresIn: 3600 },
    { accessToken: "fixture-host-normal-access-2", refreshToken: "fixture-host-normal-refresh-2", expiresIn: 3600 },
  ]
  let calls = 0
  t.mock.method(globalThis, "fetch", async url => {
    if (new URL(url).pathname === "/v2/plugin/auth/token/refresh") {
      calls++
      return Response.json({ data: replies.shift() })
    }
    return new Response("ok", { status: 200 })
  })
  const { client, maxDepth } = lockedClient(state)
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const first = await hostRefresh(plugin, client, ai, state)
  state.value.expires = Date.now() - 1
  const second = await hostRefresh(plugin, client, ai, state)

  assert.equal(first.discarded, false)
  assert.equal(second.discarded, false)
  assert.equal(calls, 2)
  assert.equal(state.value.access, "fixture-host-normal-access-2")
  assert.equal(state.value.refresh, "fixture-host-normal-refresh-2")
  assert.equal(maxDepth(), 1)
})

test("a lock callback business error is preserved and marks only the current revoked session", async t => {
  const a = account("lock-business-revoked", "fixture-lock-business-access", "fixture-lock-business-refresh", Date.now() - 1)
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    return revoked(a.refresh)
  })
  const plugin = await WorkBuddyAIAuthPlugin({ client: { auth: { lock: async (_opts, fn) => fn(a) } } })
  await assert.rejects(plugin.auth.refresh(a), error => {
    assert.equal(error.signIn, "expired")
    assert.match(error.message, /refresh token revoked/)
    return true
  })
  assert.equal(calls, 1)
  assert.match(_internal.refusedSignIn(ai, a), /refresh token revoked/)
})

test("a lock callback transient error is preserved without signing out", async t => {
  const a = account("lock-business-transient", "fixture-lock-transient-access", "fixture-lock-transient-refresh", Date.now() - 1)
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    return new Response(JSON.stringify({ code: 500, msg: "upstream fixture" }), { status: 500 })
  })
  const plugin = await WorkBuddyAIAuthPlugin({ client: { auth: { lock: async (_opts, fn) => fn(a) } } })
  await assert.rejects(plugin.auth.refresh(a), error => {
    assert.match(error.message, /upstream service error/)
    assert.equal(error.signIn, undefined)
    return true
  })
  assert.equal(calls, 1)
  assert.equal(_internal.refusedSignIn(ai, a), undefined)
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
