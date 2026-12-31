import test from "node:test"
import assert from "node:assert/strict"

process.env.NODE_ENV = "test"
const { _internal, WorkBuddyAuthPlugin, WorkBuddyAIAuthPlugin } = await import("../index.mjs")

const { servedGuard, modelSwapped, SITES, swappedBlocked } = _internal
const site = SITES.workbuddy
const ai = SITES["workbuddy-ai"]
const enc = new TextEncoder()
const cnPairs = [
  ["deepseek-v4.1-flash", "deepseek-v4.1-flash-free"],
  ["deepseek-v4.1-flash-paid", "deepseek-v4.1-flash"],
  ["glm-5.3-flash", "glm-5.3-flash-free"],
  ["glm-5.3-flash-paid", "glm-5.3-flash"],
  ["hy4.1-flash", "hy4.1-flash-free"],
  ["hy4.1-flash-paid", "hy4.1-flash"],
]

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

async function assertSwap(result, served) {
  assert.equal(result.verdict, "swapped")
  assert.equal(result.served, served)
  assert.equal(result.res.status, 503)
  assert.equal(result.res.headers.get("X-Magpie-Sign-In"), "kept")
  const { error } = await result.res.json()
  assert.equal(error.code, "model_swapped")
  assert.equal(error.type, "model_swapped")
  assert.ok(error.message.includes(served))
}

test("same model passes through byte-for-byte", async () => {
  const model = "deepseek-v4.1-flash"
  const raw = sseChunk(model) + "data: [DONE]\n\n"
  const r = await servedGuard(site, streamResponse([raw]), model)
  assert.equal(r.verdict, "same")
  assert.equal(r.res.status, 200)
  assert.equal(await r.res.text(), raw)
  assert.equal(r.res.headers.has("content-length"), false)
})

for (const [asked, served] of cnPairs) {
  test(`CN ${asked} accepts ${served} by default and with opt-in`, async () => {
    const first = sseChunk(served, "a")
    const cut = first.indexOf(served) + served.length - 2
    const last = sseChunk(served, "b") + "data: [DONE]\n\n"
    for (const allowAlias of [undefined, true]) {
      const response = streamResponse([first.slice(0, cut), first.slice(cut) + last])
      const result = await servedGuard(site, response, asked, { allowAlias })
      assert.equal(result.verdict, "alias")
      assert.equal(result.res.status, 200)
      assert.equal(await result.res.text(), sseChunk(asked, "a") + sseChunk(asked, "b") + "data: [DONE]\n\n")
    }
  })

  test(`strict CN ${asked} rejects ${served}`, async () => {
    await assertSwap(await servedGuard(site, streamResponse([sseChunk(served)]), asked, { allowAlias: false }), served)
  })
}

test("paid requests never chain to free IDs and aliases never reverse", async () => {
  const baseModels = ["deepseek-v4.1-flash", "glm-5.3-flash", "hy4.1-flash"]
  for (const base of baseModels) {
    for (const [asked, served] of [
      [base + "-paid", base + "-free"],
      [base, base + "-paid"],
      [base + "-free", base],
    ]) {
      await assertSwap(await servedGuard(site, streamResponse([sseChunk(served)]), asked), served)
    }
  }
})

test("cross-model answers and unlisted billing aliases are swaps", async () => {
  for (const asked of ["deepseek-v4.1-flash", "deepseek-v4-pro", "glm-5.4", "minimax-m4", "kimi-k3.2-flash"]) {
    for (const served of ["hy4.1-flash", "hy4.1-flash-free"]) {
      await assertSwap(await servedGuard(site, streamResponse([sseChunk(served)]), asked), served)
    }
  }
  await assertSwap(await servedGuard(site, streamResponse([sseChunk("deepseek-v4-pro-free")]), "deepseek-v4-pro"), "deepseek-v4-pro-free")
})

test("WorkBuddy AI retains only its opt-in Hy4.1 alias", async () => {
  const legacy = () => streamResponse([sseChunk("hy4.1-flash-free")])
  await assertSwap(await servedGuard(ai, legacy(), "hy4.1-flash"), "hy4.1-flash-free")
  const optIn = await servedGuard(ai, legacy(), "hy4.1-flash", { allowAlias: true })
  assert.equal(await optIn.res.text(), sseChunk("hy4.1-flash"))
  for (const [asked, served] of cnPairs.filter(([asked]) => asked !== "hy4.1-flash")) {
    await assertSwap(await servedGuard(ai, streamResponse([sseChunk(served)]), asked, { allowAlias: true }), served)
  }
})

test("JSON rewrites all three model fields and preserves the rest of the reply", async () => {
  const asked = "deepseek-v4.1-flash-paid"
  const served = "deepseek-v4.1-flash"
  const reply = (model) => ({
    model, message: { model, content: served }, response: { model, output: "hi" },
  })
  const json = JSON.stringify(reply(served))
  const result = await servedGuard(site, streamResponse([json.slice(0, 20), json.slice(20)], "application/json"), asked)
  assert.equal(result.verdict, "alias")
  assert.deepEqual(await result.res.json(), reply(asked))
})

test("a different model in a secondary field rejects the first JSON or SSE event", async () => {
  const asked = "deepseek-v4.1-flash"
  const wrong = "hy4.1-flash-free"
  const json = JSON.stringify({ model: asked, message: { model: asked + "-free" }, response: { model: wrong } })
  await assertSwap(await servedGuard(site, streamResponse([json], "application/json"), asked), wrong)
  await assertSwap(await servedGuard(site, streamResponse([`data: ${json}\n\n`]), asked), wrong)
})

test("later multiline SSE events normalize every model field across CRLF and data splits", async () => {
  const asked = "deepseek-v4.1-flash"
  const served = asked + "-free"
  const sse = `event: response.created\r\nid: step\r\ndata: {"model":"${served}",\r\ndata: "message":{"model":"${served}"},"response":{"model":"${served}"}}\r\n\r\n`
  const cut = sse.lastIndexOf(served) + 5
  const result = await servedGuard(site, streamResponse([sseChunk(asked), sse.slice(0, cut), sse.slice(cut, -3), sse.slice(-3)]), asked)
  assert.equal(result.verdict, "same")
  const text = await result.res.text()
  assert.ok(text.includes("event: response.created\r\nid: step\r\n"))
  const [, payload] = text.split("\r\ndata: ")
  assert.deepEqual(JSON.parse(payload), { model: asked, message: { model: asked }, response: { model: asked } })
})

test("unnamed SSE passes unchanged and later models are checked past the scan limit", async () => {
  const raw = 'data: {"id":"x","choices":[{"delta":{"content":"hi"}}]}\n\n'
  const asked = "deepseek-v4.1-flash"
  const noModel = await servedGuard(site, streamResponse([raw]), asked)
  assert.equal(noModel.verdict, "unknown")
  assert.equal(await noModel.res.text(), raw)
  const aliased = await servedGuard(site, streamResponse([raw, sseChunk(asked + "-free")]), asked, { maxBytes: 1 })
  assert.equal(aliased.verdict, "unknown")
  assert.equal(await aliased.res.text(), raw + sseChunk(asked))
  const wrong = await servedGuard(site, streamResponse([raw, sseChunk("glm-5.4")]), asked, { maxBytes: 1 })
  assert.equal(wrong.verdict, "unknown")
  await assert.rejects(wrong.res.text(), /glm-5\.4/)
})

test("CR-only SSE boundaries separate successive model-bearing events", async () => {
  const asked = "glm-5.3-flash"
  const first = sseChunk(asked + "-free").replaceAll("\n", "\r")
  const accepted = await servedGuard(site, streamResponse([first.slice(0, -1), first.slice(-1)]), asked)
  assert.equal(accepted.verdict, "alias")
  assert.equal(await accepted.res.text(), sseChunk(asked).replaceAll("\n", "\r"))

  const swapped = sseChunk("hy4.1-flash-free").replaceAll("\n", "\r")
  const result = await servedGuard(site, streamResponse([first + swapped]), asked)
  await assert.rejects(result.res.text(), /hy4\.1-flash-free/)
})

test("after a valid alias, either kind of mid-stream cross-model swap aborts", async () => {
  const asked = "deepseek-v4.1-flash"
  for (const served of ["hy4.1-flash-free", "glm-5.4"]) {
    const next = `data: ${JSON.stringify({ model: asked, message: { model: served } })}\n\n`
    const result = await servedGuard(site, streamResponse([sseChunk(asked + "-free"), next]), asked)
    assert.equal(result.verdict, "alias")
    await assert.rejects(result.res.text(), (error) => error.message.includes(served))
  }
})

test("a later alias aborts the stream in strict mode", async () => {
  const asked = "hy4.1-flash"
  const served = asked + "-free"
  const result = await servedGuard(site, streamResponse([sseChunk(asked), sseChunk(served)]), asked, { allowAlias: false })
  assert.equal(result.verdict, "same")
  await assert.rejects(result.res.text(), /hy4\.1-flash-free/)
})

test("loader uses the unset default, clears a now-allowed cache entry and still blocks a cross-model swap", async (t) => {
  const asked = "deepseek-v4.1-flash"
  let served = asked + "-free"
  let option
  const cn = await WorkBuddyAuthPlugin({ magpie: { option: (_, key) => key === "allow_free_alias" ? option : undefined } })
  const international = await WorkBuddyAIAuthPlugin({})
  assert.equal(cn.auth.options.find(({ key }) => key === "allow_free_alias").default, true)
  assert.notEqual(international.auth.options.find(({ key }) => key === "allow_free_alias").default, true)

  const apiKey = "fixture-loader"
  const loader = await cn.auth.loader(async () => ({ type: "api", key: apiKey }))
  const url = site.endpoint + "/v2/chat/completions"
  const upstream = t.mock.method(globalThis, "fetch", async (input) => {
    assert.equal(input, url)
    return streamResponse([sseChunk(served)])
  })
  t.after(() => swappedBlocked.delete(`workbuddy|anonymous_${apiKey.slice(-8)}|${asked}`))
  const send = () => loader.fetch(url, {
    method: "POST",
    body: JSON.stringify({ model: asked, messages: [{ role: "user", content: "Hi" }], stream: true, reasoning_effort: "none" }),
  })

  const unset = await send()
  assert.equal(unset.status, 200)
  assert.equal(await unset.text(), sseChunk(asked))

  option = false
  const strict = await send()
  assert.equal(strict.status, 503)
  assert.equal((await strict.json()).error.code, "model_swapped")
  assert.equal((await send()).status, 503)
  assert.equal(upstream.mock.callCount(), 2)

  option = true
  const reopened = await send()
  assert.equal(reopened.status, 200)
  assert.equal(await reopened.text(), sseChunk(asked))
  assert.equal(upstream.mock.callCount(), 3)

  served = "hy4.1-flash-free"
  const wrong = await send()
  assert.equal(wrong.status, 503)
  assert.equal((await wrong.json()).error.code, "model_swapped")
  assert.equal((await send()).status, 503)
  assert.equal(upstream.mock.callCount(), 4)
})

test("modelSwapped builds a 503 with kept sign-in", async () => {
  const res = modelSwapped(site, "a", "b")
  assert.equal(res.status, 503)
  assert.equal(res.headers.get("X-Magpie-Sign-In"), "kept")
  const body = await res.json()
  assert.equal(body.error.code, "model_swapped")
})
