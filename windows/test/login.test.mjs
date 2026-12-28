import assert from "node:assert/strict"
import test from "node:test"
import { createProvider } from "../provider.mjs"

const url = "https://copilot.tencent.com/login?state=synthetic"
const success = { signedIn: true, token: "private-value", userName: "private-name", billing: "sealed-test-payload" }
const local = { type: "oauth", source: "codebuddy-sdk" }

function loginWith(authenticate) {
  const { auth } = createProvider({ authenticate })
  assert.equal(auth.single, true)
  assert.equal(auth.methods.length, 1)
  assert.equal(auth.methods[0].type, "oauth")
  return auth.methods[0].authorize()
}

test("浏览器登录先给页面，等 SDK 成功才返回本机连接标记", async () => {
  let complete
  const login = await loginWith((options) => {
    assert.equal(options.environment, "internal")
    assert.equal(options.env.CODEBUDDY_API_KEY, "")
    options.onAuthUrl({ authUrl: url })
    return new Promise((resolve) => { complete = resolve })
  })
  assert.equal(login.method, "auto")
  assert.equal(login.url, url)
  let connected = false
  const result = login.callback().then((value) => { connected = true; return value })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(connected, false)
  complete(success)
  assert.deepEqual(await result, {
    type: "success", refresh: "", access: "", expires: 0,
    accountId: "WorkBuddy Code", source: "codebuddy-sdk", billing: "sealed-test-payload",
  })
})

test("SDK 已登录时无需再开浏览器", async () => {
  const login = await loginWith(async () => success)
  assert.equal(login.url, "")
  assert.equal((await login.callback()).type, "success")
})

test("登录失败与超时不会把 SDK 诊断或私密信息交给 Magpie", async () => {
  await assert.rejects(loginWith(async () => { throw new Error("private-value") }), /^Error: 腾讯登录未完成/)
  await assert.rejects(loginWith(async () => ({ signedIn: false })), /未完成/)
  const login = await loginWith(async ({ onAuthUrl }) => {
    onAuthUrl({ authUrl: url })
    throw Object.assign(new Error("private-value"), { type: "timeout" })
  })
  const result = await login.callback()
  assert.equal(result.type, "failed")
  assert.match(result.error, /超时/)
  assert.doesNotMatch(JSON.stringify(result), /private/)
})

test("不打开 HTTP、伪造域名或附带用户信息的登录地址", async () => {
  for (const authUrl of ["not a URL", "blob:https://copilot.tencent.com/id", "http://copilot.tencent.com/", "https://copilot.tencent.com.example.org/", "https://test@copilot.tencent.com/", "https://copilot.tencent.com:9999/"]) {
    await assert.rejects(loginWith(async ({ onAuthUrl }) => {
      onAuthUrl({ authUrl })
      return success
    }), /登录地址/)
  }
})

test("取消登录后迟到的 SDK 成功回调不能让 Magpie 记为已登录", async () => {
  let finish
  const login = await loginWith(({ onAuthUrl }) => {
    onAuthUrl({ authUrl: url })
    return new Promise((resolve) => { finish = resolve })
  })
  const ctl = new AbortController()
  const result = login.callback(undefined, { signal: ctl.signal })
  ctl.abort()
  finish(success)
  assert.equal((await result).type, "failed")
  assert.equal((await login.callback(undefined, { signal: ctl.signal })).type, "failed")
})

test("获取页面前取消和页面打开后取消都会中止登录进程", async () => {
  const ctl = new AbortController()
  const hooks = createProvider({ authenticate: ({ signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    ctl.abort()
  }) })
  await assert.rejects(hooks.auth.methods[0].authorize(undefined, { signal: ctl.signal }), /已取消/)
  const login = await loginWith(({ onAuthUrl, signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    onAuthUrl({ authUrl: url })
  }))
  login.cancel()
  assert.equal((await login.callback()).type, "failed")
})

test("只注册单独的国内版入口，未登录不启动 SDK，不接收其他账号", async () => {
  const hooks = createProvider({})
  const config = { provider: { workbuddy: {}, "workbuddy-ai": {} } }
  await hooks.config(config)
  assert.deepEqual(Object.keys(config.provider), ["workbuddy", "workbuddy-ai", "workbuddy-win"])
  assert.deepEqual(config.provider.workbuddy, {})
  assert.deepEqual(config.provider["workbuddy-ai"], {})
  assert.equal(hooks.auth.provider, "workbuddy-win")
  assert.equal(hooks.provider.id, hooks.auth.provider)
  const p = config.provider[hooks.auth.provider]
  for (const auth of [null, { type: "api", key: "test" }, { type: "oauth", source: "desktop" }]) {
    assert.deepEqual(await hooks.auth.loader(async () => auth), {})
    assert.equal(await hooks.provider.models(p, { auth }), p.models)
  }
})

test("按 SDK 返回的可用模型和限额加载，模型列表关闭后释放会话", async () => {
  let closed = false
  const hooks = createProvider({ createSession: () => ({
    getAvailableModelsRaw: async () => [
      { id: "example", name: "测试", maxInputTokens: 1000, maxOutputTokens: 200 },
      { id: "blocked", disabled: true }, { id: "auto" },
    ],
    close() { closed = true },
  }) })
  const auto = { id: "auto", api: { id: "auto", npm: "test" } }
  const models = await hooks.provider.models({ models: { auto } }, { auth: local })
  assert.equal(closed, true)
  assert.deepEqual(Object.keys(models), ["auto", "example"])
  assert.deepEqual(models.example.limit, { context: 1000, output: 200 })
  assert.deepEqual(models.example.api, { id: "example", npm: "test" })
  assert.equal(auto.api.id, "auto")
})

test("读取模型失败也会关闭会话，原始错误不外泄", async () => {
  let closed = false
  const hooks = createProvider({ createSession: () => ({
    getAvailableModelsRaw: async () => { throw new Error("secret") },
    close() { closed = true },
  }) })
  await assert.rejects(hooks.provider.models({}, { auth: local }), /^Error: CodeBuddy 无法读取模型列表/)
  assert.equal(closed, true)
})
