import test from "node:test"
import assert from "node:assert/strict"

process.env.NODE_ENV = "test"
const { _internal, WorkBuddyAuthPlugin, WorkBuddyAIAuthPlugin } = await import("../index.mjs")

const { servedGuard, modelSwapped, SERVED_ALIASES } = _internal
const site = { name: "WorkBuddy" }
const enc = new TextEncoder()

function streamResponse(chunks, contentType = "text/event-stream") {
  return new Response(
    new ReadableStream({
      start(ctl) {
        for (const c of chunks) ctl.enqueue(enc.encode(c))
        ctl.close()
      },
    }),
    { status: 200, headers: { "content-type": contentType, "content-length": "999" } },
  )
}

function sseChunk(model, text = "hi") {
  return `data: ${JSON.stringify({ id: "x", model, choices: [{ delta: { content: text } }] })}\n\n`
}

test("module still exports both plugins", () => {
  assert.equal(typeof WorkBuddyAuthPlugin, "function")
  assert.equal(typeof WorkBuddyAIAuthPlugin, "function")
})

test("same model passes through byte-for-byte", async () => {
  const raw = sseChunk("deepseek-v4.1-flash") + "data: [DONE]\n\n"
  const r = await servedGuard(site, streamResponse([raw]), "deepseek-v4.1-flash")
  assert.equal(r.verdict, "same")
  assert.equal(r.res.status, 200)
  assert.equal(await r.res.text(), raw)
  assert.equal(r.res.headers.has("content-length"), false)
})

test("free-suffix answer is a swap when allowAlias is off (strict default)", async () => {
  const r = await servedGuard(site, streamResponse([sseChunk("hy4.1-flash-free")]), "hy4.1-flash")
  assert.equal(r.verdict, "swapped")
  assert.equal(r.served, "hy4.1-flash-free")
  assert.equal(r.res.status, 503)
  const body = await r.res.json()
  assert.equal(body.error.code, "model_swapped")
  assert.equal(body.error.type, "model_swapped")
  assert.match(body.error.message, /hy4\.1-flash-free/)
  assert.match(body.error.message, /hy4\.1-flash/)
})

test("cross-model answer is a swap", async () => {
  for (const served of ["glm-5.4", "deepseek-v4.1-flash", "hy4.1-flash-paid", "minimax-m4"]) {
    const r = await servedGuard(site, streamResponse([sseChunk(served)]), "hy4.1-flash")
    assert.equal(r.verdict, "swapped", served)
    assert.equal(r.res.status, 503)
  }
})

test("allowAlias rewrites hy4.1-flash-free to hy4.1-flash in every chunk", async () => {
  const raw = sseChunk("hy4.1-flash-free", "a") + sseChunk("hy4.1-flash-free", "b") + "data: [DONE]\n\n"
  const r = await servedGuard(site, streamResponse([raw]), "hy4.1-flash", { allowAlias: true })
  assert.equal(r.verdict, "alias")
  assert.equal(r.res.status, 200)
  const text = await r.res.text()
  assert.equal(text.includes("hy4.1-flash-free"), false)
  assert.equal((text.match(/"model":"hy4\.1-flash"/g) || []).length, 2)
  assert.equal(text.includes("data: [DONE]"), true)
})

test("allowAlias never lets another model through", async () => {
  const r = await servedGuard(site, streamResponse([sseChunk("glm-5.4")]), "hy4.1-flash", { allowAlias: true })
  assert.equal(r.verdict, "swapped")
  assert.equal(r.res.status, 503)
})

test("allowAlias only maps the documented pair, not the reverse", async () => {
  const r = await servedGuard(site, streamResponse([sseChunk("hy4.1-flash")]), "hy4.1-flash-free", { allowAlias: true })
  assert.equal(r.verdict, "swapped")
  assert.equal(r.res.status, 503)
})

test("a model split across chunks is still read", async () => {
  const whole = sseChunk("hy4.1-flash-free")
  const cut = whole.indexOf("free")
  const r = await servedGuard(site, streamResponse([whole.slice(0, cut), whole.slice(cut)]), "hy4.1-flash")
  assert.equal(r.verdict, "swapped")
  assert.equal(r.served, "hy4.1-flash-free")
})

test("a reply that names no model passes through unchanged", async () => {
  const raw = `data: ${JSON.stringify({ id: "x", choices: [{ delta: { content: "hi" } }] })}\n\n`
  const r = await servedGuard(site, streamResponse([raw]), "deepseek-v4.1-flash")
  assert.equal(r.verdict, "unknown")
  assert.equal(r.res.status, 200)
  assert.equal(await r.res.text(), raw)
})

test("JSON reply: swap is 503, alias is rewritten", async () => {
  const json = JSON.stringify({ id: "x", model: "hy4.1-flash-free", choices: [{ message: { content: "hi" } }] })
  const strict = await servedGuard(site, streamResponse([json], "application/json"), "hy4.1-flash")
  assert.equal(strict.verdict, "swapped")
  assert.equal(strict.res.status, 503)
  const aliased = await servedGuard(site, streamResponse([json], "application/json"), "hy4.1-flash", { allowAlias: true })
  assert.equal(aliased.verdict, "alias")
  const got = await aliased.res.json()
  assert.equal(got.model, "hy4.1-flash")
  assert.equal(got.choices[0].message.content, "hi")
})

test("Messages-style event (message.model) is read", async () => {
  const raw = `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { model: "hy4.1-flash-free" } })}\n\n`
  const r = await servedGuard(site, streamResponse([raw]), "hy4.1-flash")
  assert.equal(r.verdict, "swapped")
  assert.equal(r.served, "hy4.1-flash-free")
})

test("Responses-style event (response.model) is read", async () => {
  const raw = `data: ${JSON.stringify({ type: "response.created", response: { model: "glm-5.4" } })}\n\n`
  const r = await servedGuard(site, streamResponse([raw]), "deepseek-v4.1-flash")
  assert.equal(r.verdict, "swapped")
  assert.equal(r.served, "glm-5.4")
})

test("a later chunk naming another model fails the stream", async () => {
  const raw = sseChunk("hy4.1-flash", "a") + sseChunk("glm-5.4", "b")
  const r = await servedGuard(site, streamResponse([raw]), "hy4.1-flash")
  assert.equal(r.verdict, "same")
  await assert.rejects(r.res.text(), /glm-5\.4/)
})

test("a later chunk naming the alias fails the stream when allowAlias is off", async () => {
  const raw = sseChunk("hy4.1-flash", "a") + sseChunk("hy4.1-flash-free", "b")
  const r = await servedGuard(site, streamResponse([raw]), "hy4.1-flash")
  assert.equal(r.verdict, "same")
  await assert.rejects(r.res.text(), /hy4\.1-flash-free/)
})

test("SERVED_ALIASES has exactly the documented same-model pair", () => {
  assert.deepEqual([...SERVED_ALIASES.entries()], [["hy4.1-flash-free", "hy4.1-flash"]])
})

test("modelSwapped builds a 503 with kept sign-in", async () => {
  const res = modelSwapped(site, "a", "b")
  assert.equal(res.status, 503)
  assert.equal(res.headers.get("X-Magpie-Sign-In"), "kept")
  const body = await res.json()
  assert.equal(body.error.code, "model_swapped")
})

const cn = _internal.SITES.workbuddy
const ai = _internal.SITES["workbuddy-ai"]
const flash = { allowCnFlash: true }
const flashPairs = [
  ["glm-5.3-flash", "glm-5.3-flash-free"],
  ["deepseek-v4.1-flash-paid", "deepseek-v4.1-flash"],
  ["hy4.1-flash-paid", "hy4.1-flash"],
  ["glm-5.3-flash-paid", "glm-5.3-flash"],
]

test("CN Flash aliases are opt-in and absent from WorkBuddy AI", async () => {
  const option = async plugin => (await plugin({})).auth.options.find(o => o.key === "allow_cn_flash_aliases")
  assert.equal((await option(WorkBuddyAuthPlugin)).default, false)
  assert.equal(await option(WorkBuddyAIAuthPlugin), undefined)
})

for (const [asked, served] of flashPairs) {
  test(asked + " accepts its exact CN alias only with the new switch", async () => {
    for (const [provider, options] of [[cn, {}], [cn, { allowAlias: true }], [ai, flash]]) {
      const strict = await servedGuard(provider, Response.json({ model: served }), asked, options)
      assert.equal(strict.res.status, 503)
      assert.equal((await strict.res.json()).error.code, "model_swapped")
    }
    for (const shape of [model => ({ model }), model => ({ message: { model } }), model => ({ response: { model } })]) {
      const r = await servedGuard(cn, Response.json({ ...shape(served), text: served }), asked, flash)
      assert.equal(r.verdict, "alias")
      assert.equal(r.served, served)
      assert.deepEqual(await r.res.json(), { ...shape(asked), text: served })
    }
  })

  test(asked + " checks split SSE events even when the alias appears later", async () => {
    const raw = sseChunk(served)
    const cut = raw.indexOf(served) + 3
    const done = "data: [DONE]\n\n"
    for (const first of ["", sseChunk(asked)]) {
      const r = await servedGuard(cn, streamResponse([first, raw.slice(0, cut), raw.slice(cut), done]), asked, flash)
      assert.equal(await r.res.text(), first + sseChunk(asked) + done)
    }
    const bad = await servedGuard(cn, streamResponse([raw, sseChunk("glm-5.4")]), asked, flash)
    await assert.rejects(bad.res.text(), /glm-5\.4/)
  })
}

test("CN aliases never chain, reverse, cross models or strip arbitrary suffixes", async () => {
  for (const [asked, served] of [
    ...flashPairs.map(([a, b]) => [b, a]),
    ["hy4.1-flash-paid", "hy4.1-flash-free"],
    ["glm-5.3-flash-paid", "glm-5.3-flash-free"],
    ["deepseek-v4.1-flash-paid", "deepseek-v4.1-flash-free"],
    ["deepseek-v4.1-flash-paid", "glm-5.3-flash"],
    ["kimi-k3.2-flash", "kimi-k3.2-flash-free"],
  ]) {
    const r = await servedGuard(cn, Response.json({ model: served }), asked, { ...flash, allowAlias: true })
    assert.equal(r.res.status, 503, asked + " -> " + served)
  }
})
