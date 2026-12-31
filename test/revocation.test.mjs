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

async function chat(plugin, state) {
  const loader = await plugin.auth.loader(async () => state.value)
  return loader.fetch(ai.endpoint + "/v2/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "fixture-model", messages: [{ role: "user", content: "fixture" }] }),
  })
}

function rotation(id) {
  return Response.json({ data: { accessToken: `rotated-${id}`, refreshToken: `next-${id}`, expiresIn: 3600 } })
}

test("busy renewal lock only permits live access for the original account", async t => {
  const calls = []
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([new URL(url).pathname, new Headers(init.headers).get("Authorization")])
    return new Response("ok")
  })
  for (const mode of ["expired", "logout", "switch", "live"]) {
    const a = account(mode, `busy-${mode}`, `busy-r-${mode}`, Date.now() + (mode === "expired" ? -1 : 30000))
    const state = { value: a }
    let locks = 0
    const plugin = await WorkBuddyAIAuthPlugin({ client: { auth: { lock: async () => {
      locks++
      if (mode === "logout") state.value = undefined
      if (mode === "switch") state.value = account("other", "other-access", "other-refresh")
      throw new Error("RenewBusy")
    } } } })
    const res = await chat(plugin, state)
    await res.text()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(locks, 1)
    assert.equal(_internal.refusedSignIn(ai, a), undefined)
    if (mode === "live") {
      assert.equal(res.status, 200)
      assert.ok(calls.some(([path]) => path === "/v2/chat/completions"))
      assert.ok(calls.some(([path]) => path === "/v2/report"))
      assert.ok(calls.every(([path, header]) => !path.endsWith("/refresh") && header === `Bearer ${a.access}`))
    } else {
      assert.equal(res.status, 503)
      assert.equal(res.headers.get("X-Magpie-Sign-In"), "kept")
      assert.deepEqual(calls, [])
    }
  }
})

test("account changes during config and before report flush stop delayed sends", async t => {
  const calls = []
  const state = { value: account("delay", "delay-access", "delay-refresh") }
  const other = account("delay-other", "delay-other-access", "delay-other-refresh")
  t.mock.method(globalThis, "fetch", async url => {
    const path = new URL(url).pathname
    calls.push(path)
    if (path === "/v3/config") state.value = other
    return new Response("ok")
  })
  const plugin = await WorkBuddyAIAuthPlugin({})
  assert.equal((await chat(plugin, state)).status, 503)
  assert.deepEqual(calls, ["/v3/config"])
  const a = state.value
  const res = _internal.reporting(ai, a, {}, new Response("ok"), async () => state.value)
  state.value = undefined
  await res.text()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ["/v3/config"])
})

test("ignored active save retries under lock and never replays the spent credential", async t => {
  const original = account("ignored", "ignored-access", "ignored-refresh", Date.now() - 1)
  const state = { value: original }
  const { client, maxDepth } = lockedClient(state)
  let saves = 0
  client.auth.set = async ({ body }) => {
    if (++saves === 2) state.value = body
    return { data: true }
  }
  const calls = t.mock.method(globalThis, "fetch", async () => rotation("ignored"))
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const fresh = () => _internal.fresh(ai, client, state.value, async () => state.value)
  assert.equal((await fresh()).access, "rotated-ignored")
  assert.equal(state.value, original)
  assert.equal((await plugin.auth.refresh(original)).access, "rotated-ignored")
  assert.equal((await fresh()).access, "rotated-ignored")
  assert.equal(state.value.refresh, "next-ignored")
  assert.equal(saves, 2)
  assert.equal(calls.mock.callCount(), 1)
  assert.equal(maxDepth(), 1)
})

test("direct fresh checks before an unconditional save and after a silent switch", async t => {
  for (const mode of ["before", "during"]) {
    const old = account(mode, `direct-${mode}`, `direct-r-${mode}`, Date.now() - 1)
    const other = account("replacement", "other", "other-r")
    const state = { value: old }
    const { client } = lockedClient(state)
    let writes = 0
    client.auth.set = async ({ body }) => {
      writes++
      state.value = mode === "before" ? body : other
      return { data: true }
    }
    t.mock.method(globalThis, "fetch", async () => {
      if (mode === "before") state.value = other
      return rotation(mode)
    })
    await assert.rejects(_internal.fresh(ai, client, old, async () => state.value), { name: "StaleRenewalError" })
    assert.equal(state.value, other)
    assert.equal(writes, mode === "before" ? 0 : 1)
  }
})

for (const mode of ["reauth", "logout", "switch"]) {
  for (const outcome of ["success", "revocation"]) {
    test(`host keeps the original account key on ${mode} after ${outcome}`, async t => {
      const id = `${mode}-${outcome}`
      const original = account(id, `access-${id}`, `refresh-${id}`, Date.now() - 1)
      const replacement = account(mode === "reauth" ? id : "other", `new-${id}`, `new-r-${id}`)
      const rows = { first: original, second: replacement }
      let selected = "first"
      const key = selected
      const state = { get value() { return rows[key] }, set value(v) { rows[key] = v } }
      const { client, maxDepth } = lockedClient(state)
      const plugin = await WorkBuddyAIAuthPlugin({ client })
      const calls = t.mock.method(globalThis, "fetch", async () => {
        if (mode === "switch") selected = "second"
        else rows.first = mode === "logout" ? undefined : replacement
        return outcome === "success" ? rotation(id) : revoked(id)
      })
      const result = hostRefresh(plugin, client, ai, state)
      if (outcome === "success") {
        const { fields, discarded } = await result
        assert.equal(fields.access, `rotated-${id}`)
        assert.equal(discarded, mode !== "switch")
        if (mode === "switch") assert.equal(rows.first.access, fields.access)
      } else if (mode === "switch") await assert.rejects(result, { signIn: "expired" })
      else assert.ok((await result).suppressed)
      assert.equal(rows[selected], mode === "logout" ? undefined : replacement)
      assert.equal(_internal.refusedSignIn(ai, replacement), undefined)
      assert.equal(maxDepth(), 1)
      assert.equal(calls.mock.callCount(), 1)
    })
  }
}

test("a shared refresh success cannot transfer access to a different owner", async t => {
  const plugin = await WorkBuddyAIAuthPlugin({})
  const first = account("first", "first-a", "shared-success")
  const second = account("second", "second-a", first.refresh)
  const calls = t.mock.method(globalThis, "fetch", async () => rotation("first"))
  const results = await Promise.allSettled([plugin.auth.refresh(first), plugin.auth.refresh(second)])
  assert.equal(results[0].value.access, "rotated-first")
  assert.equal(results[1].status, "rejected")
  await assert.rejects(plugin.auth.refresh(second), /renewal pending/)
  assert.equal(calls.mock.callCount(), 1)
  assert.equal(_internal.refusedSignIn(ai, second), undefined)
})

test("a repeated callback or release error cannot spend the credential twice", async t => {
  for (const mode of ["repeat", "release"]) {
    const a = account(mode, `${mode}-a`, `${mode}-r`, Date.now() - 1)
    const state = { value: a }
    const calls = t.mock.method(globalThis, "fetch", async () => rotation(mode))
    const client = { auth: {
      lock: async (_, fn) => {
        await fn(state.value)
        if (mode === "repeat") await fn(state.value)
        else throw new Error("release")
      },
      set: async ({ body }) => { state.value = body },
    } }
    const plugin = await WorkBuddyAIAuthPlugin({ client })
    const res = await chat(plugin, state)
    assert.equal(res.status, 503)
    assert.equal(res.headers.get("X-Magpie-Sign-In"), "kept")
    assert.equal(state.value.access, `rotated-${mode}`)
    assert.equal(calls.mock.callCount(), 1)
  }
})

test("model listing rechecks silent writes without nesting the renewal lock", async t => {
  const a = account("list", "list-a", "list-r", Date.now() - 1)
  const state = { value: a }
  const { client, maxDepth } = lockedClient(state)
  client.auth.set = async () => ({ data: true })
  const plugin = await WorkBuddyAIAuthPlugin({ client })
  const paths = []
  t.mock.method(globalThis, "fetch", async url => {
    paths.push(new URL(url).pathname)
    return rotation("list")
  })
  await plugin.provider.models({ models: {} }, { auth: a })
  assert.deepEqual(paths, ["/v2/plugin/auth/token/refresh"])
  assert.equal((await plugin.auth.refresh(a)).access, "rotated-list")
  assert.equal(paths.length, 1)
  assert.equal(maxDepth(), 1)
})

test("seven independent authorizations isolate one refusal and reuse six rotations", async t => {
  const accounts = Array.from({ length: 7 }, (_, i) => account(`row-${i}`, `row-a-${i}`, `row-r-${i}`))
  const calls = t.mock.method(globalThis, "fetch", async (_, init) => {
    const token = new Headers(init.headers).get("X-Refresh-Token")
    return token === accounts[0].refresh ? revoked(token) : rotation(token)
  })
  const plugin = await WorkBuddyAIAuthPlugin({})
  for (let round = 0; round < 2; round++) {
    await assert.rejects(plugin.auth.refresh(accounts[0]), { signIn: "expired" })
    for (const a of accounts.slice(1)) assert.equal((await plugin.auth.refresh(a)).access, `rotated-${a.refresh}`)
  }
  assert.equal(calls.mock.callCount(), 7)
  const state = { value: accounts[0] }
  assert.equal((await chat(plugin, state)).headers.get("X-Magpie-Sign-In"), "expired")
  assert.equal(calls.mock.callCount(), 7)
})

test("refresh distinguishes explicit revocation from ambiguous and transient failures", async t => {
  const plugin = await WorkBuddyAIAuthPlugin({})
  for (const [status, code, msg, expired] of [
    [400, 0, "invalid_grant", true], [400, 12153, "revoked", true], [401, 0, "revoked", true],
    [400, 12153, "", false], [401, 0, "", false], [400, 0, "revoked", false],
    [429, 12153, "invalid_grant", false], [503, 12153, "invalid_grant", false],
  ]) {
    const id = `${status}-${code}-${msg}`
    t.mock.method(globalThis, "fetch", async () => Response.json({ code, msg }, { status }))
    const a = account(id, `a-${id}`, `r-${id}`)
    await assert.rejects(plugin.auth.refresh(a), error => (error.signIn === "expired") === expired)
    assert.equal(!!_internal.refusedSignIn(ai, a), expired)
  }
})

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

async function hostRefresh(plugin, client, site, state, { switchAfter, switchOnError, original = state.value } = {}) {
  let fields
  let discarded = false
  let suppressed = false
  await client.auth.lock({ path: { id: site.id } }, async held => {
    if (!sameStored(held, original)) return
    try {
      fields = await plugin.auth.refresh(held)
    } catch (error) {
      if (switchOnError !== undefined) state.value = switchOnError
      if (sameStored(state.value, held)) throw error
      suppressed = true
      return
    }
    if (switchAfter !== undefined) state.value = switchAfter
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

  assert.equal(response.status, 503)
  assert.equal(response.headers.get("X-Magpie-Sign-In"), "kept")
  assert.deepEqual(calls, [])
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
  const reauthorized = account(stored.uid, "fixture-new-access", "fixture-new-refresh", Date.now() + 3600_000)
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
  const reauthorized = account(old.uid, "fixture-late-revoked-new-access", "fixture-late-revoked-new-refresh", Date.now() + 3600_000)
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
  const before = await hostRefresh(plugin, client, ai, state, { original: old })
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

test("loader lock callbacks preserve revocation and temporary failures", async t => {
  const previous = _internal.settleMs
  _internal.settleMs = []
  t.after(() => { _internal.settleMs = previous })
  for (const status of [401, 503]) {
    const a = account(`callback-${status}`, `a-${status}`, `r-${status}`, Date.now() - 1)
    const state = { value: a }
    const { client, maxDepth } = lockedClient(state)
    const paths = []
    t.mock.method(globalThis, "fetch", async url => {
      paths.push(new URL(url).pathname)
      return status === 401 ? revoked(a.refresh) : new Response("invalid_grant", { status })
    })
    const plugin = await WorkBuddyAIAuthPlugin({ client })
    const res = await chat(plugin, state)
    assert.equal(res.status, status)
    assert.equal(res.headers.get("X-Magpie-Sign-In"), status === 401 ? "expired" : "kept")
    assert.deepEqual(paths, ["/v2/plugin/auth/token/refresh"])
    assert.equal(maxDepth(), 1)
  }
})

test("refresh hook preserves business errors and marks only the revoked session", async t => {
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

test("refresh hook preserves transient errors without signing out", async t => {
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

test("domestic key requests classify 12153 without a device token", async t => {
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
