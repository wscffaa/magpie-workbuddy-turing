import { chatResponse } from "./chat.mjs"
import { readUsage } from "./usage.mjs"

const ID = "workbuddy-win"
const NAME = "WorkBuddy Code 国内版（Windows）"
const SOURCE = "codebuddy-sdk"
const BASE = "https://workbuddy-win.invalid/v1"

function sdkOptions() {
  return {
    environment: "internal",
    executable: process.versions.bun ? "node.exe" : process.execPath,
    // 只走用户点击确认的国内版登录，不从启动 Magpie 的终端借用密钥。
    env: {
      CODEBUDDY_INTERNET_ENVIRONMENT: "internal",
      CODEBUDDY_API_KEY: "",
      CODEBUDDY_AUTH_TOKEN: "",
      CODEBUDDY_BASE_URL: "",
      CODEBUDDY_CUSTOM_HEADERS: "",
    },
  }
}

function loginError(error) {
  if (error?.type === "timeout") return "登录超时，请重新点击登录。"
  if (error?.type === "cancelled" || error?.name === "AbortError") return "已取消登录。"
  if (error?.type === "network_error") return "无法连接腾讯登录服务，请检查网络。"
  if (error?.name === "CLIStartupError" || error?.code === "ENOENT") return "CodeBuddy 启动失败，请检查 Node.js 及插件依赖。"
  return "腾讯登录未完成，请重新登录。"
}

async function authorize(authenticate, initialSignal) {
  initialSignal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  initialSignal?.addEventListener("abort", cancel, { once: true })
  let show, fail
  // SDK 先给授权地址、后给登录结果。已有登录时它会直接返回结果。
  const page = new Promise((resolve, reject) => { show = resolve; fail = reject })
  const result = Promise.resolve().then(() => authenticate({
    ...sdkOptions(),
    signal: controller.signal,
    onAuthUrl({ authUrl } = {}) {
      if (!URL.canParse(authUrl)) return fail(new Error("腾讯登录地址无效。"))
      const url = new URL(authUrl)
      if (url.protocol !== "https:" || url.origin !== "https://copilot.tencent.com" || url.username || url.password) {
        return fail(new Error("拒绝打开非预期的腾讯登录地址。"))
      }
      show(url.href)
    },
  })).then((verified) => {
    controller.signal.throwIfAborted()
    if (!verified?.signedIn) throw new Error("Missing SDK account")
    show("")
    return { type: "success", access: "", refresh: "", expires: 0, source: SOURCE, accountId: "WorkBuddy Code", billing: verified.billing }
  }).catch((error) => {
    const message = loginError(error)
    fail(new Error(message))
    return { type: "failed", error: message }
  })
  let url
  try {
    url = await page
  } catch (error) {
    cancel()
    throw error
  } finally {
    initialSignal?.removeEventListener("abort", cancel)
  }
  return {
    url,
    instructions: url ? "在腾讯页面完成登录后返回 Magpie，授权结果会自动同步。" : "已连接本机 CodeBuddy 登录。",
    method: "auto",
    cancel,
    async callback(_code, { signal } = {}) {
      if (signal?.aborted) cancel()
      signal?.addEventListener("abort", cancel, { once: true })
      try {
        const response = await result
        return controller.signal.aborted ? { type: "failed", error: "已取消登录。" } : response
      } finally {
        signal?.removeEventListener("abort", cancel)
      }
    },
  }
}

function connected(auth) {
  return auth?.type === "oauth" && auth.source === SOURCE
}

const autoModel = { name: "自动选择（CodeBuddy）", tool_call: true, attachment: false, temperature: false }

export function createProvider({ authenticate, createSession }) {
  const open = (options) => createSession({
    ...sdkOptions(),
    // 即使 SDK 仍在初始化事件里列出内置工具，执行前也一律拒绝。
    tools: [],
    hooks: {
      PreToolUse: [{ matcher: "*", hooks: [async () => ({ decision: "block", reason: "此插件不在本机执行工具。" })] }],
    },
    canUseTool: async () => ({ behavior: "deny", message: "此插件不在本机执行工具。", interrupt: true }),
    strictMcpConfig: true,
    settingSources: [],
    persistSession: false,
    maxTurns: 1,
    ...options,
  })
  return {
    async config(config) {
      config.provider ??= {}
      config.provider[ID] = {
        name: NAME, npm: "@ai-sdk/openai-compatible", api: BASE, models: { auto: { ...autoModel } },
      }
    },
    auth: {
      provider: ID,
      single: true,
      methods: [{ type: "oauth", label: "腾讯账号登录（浏览器）", authorize: (_, ctx) => authorize(authenticate, ctx?.signal) }],
      async usage(getAuth, _provider, { signal } = {}) {
        const auth = await getAuth()
        if (!connected(auth)) return { error: "请先登录 WorkBuddy Code。", windows: [] }
        return readUsage(auth, signal)
      },
      async loader(getAuth) {
        if (!connected(await getAuth())) return {}
        return {
          baseURL: BASE,
          async fetch(input, init) {
            if (!connected(await getAuth())) throw new Error("请先在 Magpie 登录 WorkBuddy Code。")
            return chatResponse(input, init, open)
          },
        }
      },
    },
    provider: {
      id: ID,
      async models(provider, { auth, signal } = {}) {
        if (!connected(auth)) return provider.models
        signal?.throwIfAborted()
        const session = open()
        const stop = () => session.close()
        signal?.addEventListener("abort", stop, { once: true })
        try {
          const models = await session.getAvailableModelsRaw()
          signal?.throwIfAborted()
          const base = provider.models.auto
          const entries = models.filter((m) => m.id && !m.disabled && m.id !== "auto").map((m) => {
            const limit = { ...base.limit }
            if (m.maxInputTokens > 0) limit.context = m.maxInputTokens
            if (m.maxOutputTokens > 0) limit.output = m.maxOutputTokens
            const capabilities = { ...base.capabilities, toolcall: m.supportsToolCall !== false }
            return [m.id, { ...base, id: m.id, name: m.name || m.id, api: { ...base.api, id: m.id }, capabilities, limit }]
          })
          return { auto: base, ...Object.fromEntries(entries) }
        } catch {
          signal?.throwIfAborted()
          throw new Error("CodeBuddy 无法读取模型列表，请检查网络和登录状态。")
        } finally {
          signal?.removeEventListener("abort", stop)
          session.close()
        }
      },
    },
  }
}
