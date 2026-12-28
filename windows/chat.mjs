import { randomUUID } from "node:crypto"
import { clientCalls, clientTools } from "./tools.mjs"

function failure(status, message) {
  const type = { 400: "invalid_request_error", 401: "authentication_error", 429: "rate_limit_error" }[status] ?? "api_error"
  const headers = status === 401 ? { "X-Magpie-Sign-In": "expired" } : {}
  return Response.json({ error: { message, type } }, { status, headers })
}

function upstream(error) {
  // SDK 异常可能包含 CLI 的诊断输出，不能把原文回传给调用方。
  const details = [error?.message, ...(Array.isArray(error?.errors) ? error.errors : [])].join("\n")
  if (/\b401\b|authentication required|not authenticated|not logged in|please log ?in|未登录|重新登录/i.test(details)) {
    return failure(401, "CodeBuddy 登录已失效，请在 Magpie 中重新登录。")
  }
  if (/\b429\b|rate limit/i.test(details)) return failure(429, "CodeBuddy 已限流，请稍后重试。")
  return failure(502, "CodeBuddy 没能完成对话，请检查登录状态、网络及所选模型。")
}

function textOf(content) {
  if (typeof content === "string") return content
  if (Array.isArray(content) && content.every((part) => part?.type === "text" && typeof part.text === "string")) {
    return content.map((part) => part.text).join("\n")
  }
  return null
}

function promptOf(messages) {
  if (!Array.isArray(messages) || !messages.length) return null
  const turns = []
  for (const message of messages) {
    if (!["system", "developer", "user", "assistant", "tool"].includes(message?.role)) return null
    const content = textOf(message.content)
    const turn = { role: message.role, content }
    if (message.role === "assistant" && message.tool_calls?.length) {
      if (!Array.isArray(message.tool_calls) || message.tool_calls.some((call) =>
        call?.type !== "function" || !call.id || !call.function?.name || typeof call.function.arguments !== "string")) return null
      turn.tool_calls = message.tool_calls
    } else if (content == null) return null
    if (message.role === "tool") {
      if (typeof message.tool_call_id !== "string" || !message.tool_call_id) return null
      turn.tool_call_id = message.tool_call_id
    }
    turns.push(turn)
  }
  const last = turns.at(-1)
  if (last.role !== "tool" && (last.role !== "user" || !last.content.trim())) return null
  // SDK 接收单条用户消息。把对话作为数据经标准输入传递，避免用户输入被当作 CLI 斜杠命令。
  return JSON.stringify(turns)
}

function usageOf(usage) {
  if (!usage) return undefined
  const cached = usage.cache_read_input_tokens ?? 0
  const input = usage.input_tokens + cached + (usage.cache_creation_input_tokens ?? 0)
  const output = usage.output_tokens
  return { prompt_tokens: input, completion_tokens: output, total_tokens: input + output, prompt_tokens_details: { cached_tokens: cached } }
}

async function* answer(session, prompt, signal, tools) {
  const stop = () => session.close()
  signal.addEventListener("abort", stop, { once: true })
  try {
    signal.throwIfAborted()
    await session.send(prompt)
    let sent = false
    let full = ""
    let finish = "stop"
    for await (const msg of session.stream()) {
      signal.throwIfAborted()
      if (msg.type === "error" || msg.error || msg.is_error || (msg.type === "result" && msg.subtype !== "success")) {
        throw Object.assign(new Error(msg.error?.message ?? msg.error ?? msg.result), { errors: msg.errors })
      }
      if (msg.type === "stream_event") {
        const e = msg.event
        if (e.type === "content_block_delta" && e.delta.type === "text_delta" && e.delta.text) {
          sent = true
          yield { text: e.delta.text }
        }
        if (e.type === "message_delta" && e.delta.stop_reason === "max_tokens") finish = "length"
      }
      if (msg.type === "assistant") {
        if (msg.message.stop_reason === "max_tokens") finish = "length"
        // SDK 有时先把登录错误作为 assistant 给出，随后才抛异常。等 result 确认后再发送全文。
        if (!sent) full += msg.message.content.filter((p) => p.type === "text").map((p) => p.text).join("")
        const calls = clientCalls(msg.message.content, tools)
        if (calls.length) {
          // 在第一轮请求工具时交还给客户端，SDK 无需继续推理或执行。
          session.close()
          if (full) yield { text: full }
          yield { calls }
          yield { finish: "tool_calls", usage: usageOf(msg.message.usage) }
          return
        }
      }
      if (msg.type === "result") {
        if (tools.required) throw new Error("Missing required tool call")
        if (!sent && !full && !msg.result) throw new Error("Incomplete result")
        if (!sent) yield { text: full || msg.result }
        yield { finish, usage: usageOf(msg.usage) }
        return
      }
    }
    throw new Error("Missing result")
  } finally {
    signal.removeEventListener("abort", stop)
    session.close()
  }
}

function streamed(meta, events, first, session, includeUsage) {
  const encoder = new TextEncoder()
  let current = first
  const stream = new ReadableStream({
    async pull(controller) {
      const send = (data) => controller.enqueue(encoder.encode("data: " + data + "\n\n"))
      try {
        const next = current ?? await events.next()
        const initial = !!current
        current = null
        if (!next.done) {
          const { text, finish, usage, calls } = next.value
          const delta = initial ? { role: "assistant" } : {}
          if (text) delta.content = text
          if (calls) delta.tool_calls = calls.map((call, index) => ({ index, ...call }))
          const chunk = { ...meta, object: "chat.completion.chunk" }
          send(JSON.stringify({ ...chunk, choices: [{ index: 0, delta, finish_reason: finish ?? null }] }))
          if (includeUsage && usage) send(JSON.stringify({ ...chunk, choices: [], usage }))
          return
        }
      } catch (error) {
        send(await upstream(error).text())
      }
      send("[DONE]")
      controller.close()
    },
    async cancel() {
      session.close()
      await events.return()
    },
  })
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" } })
}

export async function chatResponse(input, init, open) {
  const request = new Request(input, init)
  if (request.method !== "POST" || !new URL(request.url).pathname.endsWith("/chat/completions")) {
    return failure(400, "Windows 版仅支持 Chat Completions。")
  }
  let body
  try {
    body = await request.json()
  } catch {
    request.signal.throwIfAborted()
    return failure(400, "请求体不是有效的 JSON。")
  }
  const prompt = promptOf(body?.messages)
  if (!prompt) return failure(400, "请发送以用户消息或工具结果结尾的文本对话，暂不支持图片或文件。")
  const tools = clientTools(body)
  if (!tools) return failure(400, "请检查函数名称、参数定义和 tool_choice。")
  if (typeof body.model !== "string" || !body.model.trim() || body.model.startsWith("-")) return failure(400, "请选择有效的模型。")
  const meta = { id: "chatcmpl-" + randomUUID(), created: Math.floor(Date.now() / 1000), model: body.model }
  try {
    const session = open({
      ...(body.model === "auto" ? {} : { model: body.model }),
      systemPrompt: "The input is a JSON transcript. Follow the roles in order. Respond as assistant to the last turn. " +
        (tools.required ? "Use a function from the mp server." : "Only use tools from the mp server if supplied and needed."),
      mcpServers: tools.servers,
      includePartialMessages: !!body.stream,
    })
    const events = answer(session, prompt, request.signal, tools)
    // 首个事件前的登录、网络错误应返回正确的 HTTP 状态码。
    if (body.stream) return streamed(meta, events, await events.next(), session, body.stream_options?.include_usage)
    let content = ""
    let calls
    let final
    for await (const event of events) {
      if (event.text) content += event.text
      else if (event.calls) calls = event.calls
      else final = event
    }
    const message = { role: "assistant", content: content || null, ...(calls ? { tool_calls: calls } : {}) }
    return Response.json({ ...meta, object: "chat.completion", choices: [{ index: 0, message, finish_reason: final.finish }], usage: final.usage })
  } catch (error) {
    request.signal.throwIfAborted()
    return upstream(error)
  }
}
