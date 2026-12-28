import assert from "node:assert/strict"
import test from "node:test"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { createProvider } from "../provider.mjs"
import { clientTools } from "../tools.mjs"

const ask = { model: "auto", messages: [{ role: "user", content: "你好" }] }
const usage = { input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 2, cache_creation_input_tokens: 1 }
const result = { type: "result", subtype: "success", result: "你好！", usage }
const whole = { type: "assistant", message: { content: [{ type: "text", text: "你好！" }], stop_reason: "end_turn" } }
const delta = (text) => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } })

async function fixture(events) {
  const state = { closed: false, signedIn: true }
  const hooks = createProvider({
    createSession(options) {
      state.options = options
      return {
        async send(prompt) { state.prompt = prompt },
        async *stream() {
          for (const event of events) {
            if (event instanceof Error) throw event
            yield event
          }
        },
        close() { state.closed = true },
      }
    },
  })
  const loader = await hooks.auth.loader(async () => state.signedIn ? { type: "oauth", source: "codebuddy-sdk" } : null)
  const url = loader.baseURL + "/chat/completions"
  const post = (body = ask, signal) => loader.fetch(url, { method: "POST", body: JSON.stringify(body), signal })
  return { state, loader, url, post }
}

test("本机登录过期后不再调用 SDK", async () => {
  const { state, post } = await fixture([])
  state.signedIn = false
  await assert.rejects(post(), /登录/)
  assert.equal(state.options, undefined)
})

test("只发一次多轮文本，通过 SDK 保持模型选择并禁用本地工具", async () => {
  const { state, loader, url } = await fixture([whole, result])
  const messages = [
    { role: "system", content: "用中文" }, { role: "user", content: "你好" },
    { role: "assistant", content: "你好！" }, { role: "user", content: [{ type: "text", text: "/login" }] },
  ]
  const response = await loader.fetch(new Request(url, { method: "POST", body: JSON.stringify({ model: "example", messages }) }))
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.deepEqual(data.choices[0].message, { role: "assistant", content: "你好！" })
  assert.equal(data.usage.total_tokens, 13)
  assert.equal(data.usage.prompt_tokens_details.cached_tokens, 2)
  assert.equal(data.model, "example")
  assert.equal(state.options.model, "example")
  assert.equal(state.options.environment, "internal")
  assert.deepEqual(state.options.tools, [])
  assert.equal((await state.options.canUseTool("Bash")).behavior, "deny")
  const [guard] = state.options.hooks.PreToolUse
  assert.equal(guard.matcher, "*")
  for (const tool_name of ["Bash", "Read", "PowerShell", "mcp__mp__example"]) {
    assert.equal((await guard.hooks[0]({ tool_name })).decision, "block")
  }
  assert.equal(state.options.strictMcpConfig, true)
  assert.equal(state.options.persistSession, false)
  assert.deepEqual(state.options.settingSources, [])
  assert.deepEqual(JSON.parse(state.prompt), [...messages.slice(0, 3), { role: "user", content: "/login" }])
  assert.equal(state.closed, true)
})

test("流式输出只返回文本增量，跳过内部事件和重复的全文，最后返回用量", async () => {
  const privateEvent = { type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hidden" } } }
  const { state, post } = await fixture([privateEvent, delta("你好"), delta("！"), whole, result])
  const response = await post({ ...ask, stream: true, stream_options: { include_usage: true } })
  assert.equal(response.status, 200)
  assert.match(response.headers.get("content-type"), /^text\/event-stream/)
  const text = await response.text()
  assert.doesNotMatch(text, /hidden/)
  const frames = text.trim().split("\n\n").map((line) => line.slice(6))
  assert.equal(frames.pop(), "[DONE]")
  const chunks = frames.map((s) => JSON.parse(s))
  assert.equal(chunks[0].choices[0].delta.role, "assistant")
  assert.equal(chunks.map((c) => c.choices[0]?.delta.content).join(""), "你好！")
  assert.equal(chunks[2].choices[0].finish_reason, "stop")
  assert.equal(chunks[3].usage.total_tokens, 13)
  assert.equal(new Set(chunks.map((c) => c.id)).size, 1)
  assert.equal(state.options.model, undefined)
  assert.equal(state.closed, true)
})

test("SDK 只有最终结果时仍能完成对话", async () => {
  const { post } = await fixture([result])
  assert.equal((await (await post()).json()).choices[0].message.content, result.result)
})

test("非流式回复保留连续的多条助手文本", async () => {
  const more = { type: "assistant", message: { content: [{ type: "text", text: "第二段" }] } }
  const { post } = await fixture([whole, more, result])
  assert.equal((await (await post()).json()).choices[0].message.content, "你好！第二段")
})

test("SDK 把登录错误当作助手消息输出时，流式和普通请求均返回 401", async () => {
  const error = "Authentication required. Please use /login command to sign in to your account"
  for (const stream of [true, false]) {
    const { post, state } = await fixture([
      { type: "assistant", message: { content: [{ type: "text", text: error }] } },
      new Error(error),
    ])
    const response = await post({ ...ask, stream })
    assert.equal(response.status, 401)
    assert.equal(response.headers.get("X-Magpie-Sign-In"), "expired")
    assert.match((await response.json()).error.message, /重新登录/)
    assert.equal(state.closed, true)
  }
})

test("限流、异常断流、缺少最终结果都不会伪装为完成或泄露诊断", async () => {
  for (const [events, status] of [
    [[new Error("429 private")], 429],
    [[{ type: "error", error: "private" }], 502],
    [[{ type: "result", subtype: "error_during_execution", is_error: true, errors: ["401 private"] }], 401],
    [[Object.assign(new Error("private"), { errors: ["failure", "rate limit"] })], 429],
    [[whole], 502],
  ]) {
    const { post, state } = await fixture(events)
    const response = await post()
    assert.equal(response.status, status)
    assert.doesNotMatch(await response.text(), /private/)
    assert.equal(state.closed, true)
  }
  const { post } = await fixture([delta("开始"), new Error("private")])
  const text = await (await post({ ...ask, stream: true })).text()
  assert.match(text, /"error"/)
  assert.doesNotMatch(text, /private|"finish_reason":"stop"/)
  assert.ok(text.endsWith("data: [DONE]\n\n"))
})

test("请求格式错误或功能不支持时不会启动会话", async () => {
  const { state, post, loader, url } = await fixture([])
  for (const body of [
    null, {}, { ...ask, messages: [] }, { ...ask, model: "--help" },
    { ...ask, messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://example.org" } }] }] },
    { ...ask, tools: [{ type: "function" }] },
  ]) assert.equal((await post(body)).status, 400)
  assert.equal((await loader.fetch(url, { method: "POST", body: "{" })).status, 400)
  assert.equal((await loader.fetch(url, { method: "GET" })).status, 400)
  assert.equal(state.options, undefined)
})

test("取消读取流会关闭 SDK，预先取消的请求不再发送", async () => {
  const { state, post } = await fixture([delta("一"), delta("二"), result])
  const response = await post({ ...ask, stream: true })
  const reader = response.body.getReader()
  await reader.read()
  await reader.cancel()
  assert.equal(state.closed, true)
  const second = await fixture([result])
  await assert.rejects(second.post(ask, AbortSignal.abort()), { name: "AbortError" })
  assert.equal(second.state.prompt, undefined)
})

const schema = { type: "object", properties: { city: { type: "string" } }, required: ["city"] }
const tools = [{ type: "function", function: { name: "forecast", parameters: schema, description: "天气" } }]
const use = { type: "tool_use", id: "call-1", name: "mcp__mp__forecast", input: { city: "台北" } }
const toolMessage = { type: "assistant", message: { content: [use], stop_reason: "tool_use", usage } }

test("进程内 MCP 能列出完整参数定义，执行工具始终失败", async () => {
  const server = clientTools({ tools }).servers.mp.instance
  const client = new Client({ name: "test", version: "1.0.0" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await Promise.all([server.connect(a), client.connect(b)])
    const list = await client.listTools()
    assert.equal(list.tools.length, 1)
    assert.equal(list.tools[0].name, "forecast")
    assert.deepEqual(list.tools[0].inputSchema, schema)
    assert.equal((await client.callTool({ name: "forecast", arguments: use.input })).isError, true)
  } finally {
    await client.close()
    await server.close()
  }
})

test("把模型的函数请求交回客户端，下一轮可以带工具结果", async () => {
  const { state, post } = await fixture([toolMessage, new Error("should not continue")])
  const response = await post({ ...ask, tools })
  assert.equal(response.status, 200)
  const [choice] = (await response.json()).choices
  assert.equal(choice.finish_reason, "tool_calls")
  assert.deepEqual(choice.message.tool_calls, [{
    id: use.id, type: "function", function: { name: "forecast", arguments: JSON.stringify(use.input) },
  }])
  assert.equal(state.closed, true)
  const next = await fixture([result])
  const messages = [...ask.messages, choice.message, { role: "tool", tool_call_id: use.id, content: "多云" }]
  assert.equal((await next.post({ ...ask, messages, tools })).status, 200)
  assert.deepEqual(JSON.parse(next.state.prompt), messages)
})

test("流式函数参数和结束原因各发送一次", async () => {
  const { post } = await fixture([toolMessage])
  const response = await post({ ...ask, stream: true, tools, tool_choice: "required" })
  const lines = (await response.text()).trim().split("\n\n")
  const [call, end] = lines.slice(0, 2).map((line) => JSON.parse(line.slice(6)).choices[0])
  assert.equal(call.delta.role, "assistant")
  assert.equal(call.delta.tool_calls[0].index, 0)
  assert.equal(call.delta.tool_calls[0].function.name, "forecast")
  assert.equal(end.finish_reason, "tool_calls")
  assert.equal(lines[2], "data: [DONE]")
})

test("拒绝 SDK 本机工具、未声明函数和冲突的工具定义", async () => {
  for (const name of ["Read", "Bash", "mcp__mp__other"]) {
    const { post } = await fixture([{ type: "assistant", message: { content: [{ ...use, name }] } }])
    assert.equal((await post({ ...ask, tools })).status, 502)
  }
  const { post } = await fixture([toolMessage])
  assert.equal((await post({ ...ask, tools, tool_choice: "none" })).status, 502)
  assert.equal((await post({ ...ask, tools: [...tools, ...tools] })).status, 400)
  assert.equal((await post({ ...ask, tools, tool_choice: { type: "function", function: { name: "wrong" } } })).status, 400)
})
