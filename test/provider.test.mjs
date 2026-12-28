import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// 只测试插件入口和协议，离线测试不需要桌面客户端或真实登录。
process.env.NODE_ENV = "test"
process.env.MAGPIE_WORKBUDDY_DEVICE_TOKEN = "0"
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const entry = await import(new URL("../" + pkg.main, import.meta.url))

test("Windows setup selects the original WorkBuddy browser method and ships both providers", async () => {
  const installer = readFileSync(new URL("../install.cmd", import.meta.url), "utf8")
  assert.ok(pkg.files.includes("install.cmd"))
  assert.deepEqual(Object.keys(entry).sort(), ["WorkBuddyAIAuthPlugin", "WorkBuddyAuthPlugin"])
  const choice = installer.match(/plugin login workbuddy (\d+)/)
  assert.ok(choice)

  const config = {}
  for (const [factory, id] of [[entry.WorkBuddyAuthPlugin, "workbuddy"], [entry.WorkBuddyAIAuthPlugin, "workbuddy-ai"]]) {
    const hooks = await factory({ client: {} })
    await hooks.config(config)
    assert.equal(hooks.provider.id, id)
    assert.equal(hooks.auth.provider, id)
    assert.equal(typeof hooks.auth.loader, "function")
    assert.equal(typeof hooks.auth.usage, "function")
    assert.equal(typeof hooks.auth.checkin, "function")
    if (id === "workbuddy") assert.equal(hooks.auth.methods[Number(choice[1]) - 1].label, "WorkBuddy account (browser)")
  }
  assert.deepEqual(Object.keys(config.provider).sort(), ["workbuddy", "workbuddy-ai"])
})

test("WorkBuddy browser sign-in and the account card use the original CN provider", async (t) => {
  const requests = []
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input)
    requests.push([url.origin, url.pathname])
    const reply = (data) => Response.json({ code: 0, data })
    switch (url.pathname) {
      case "/v2/plugin/auth/state":
        assert.equal(url.searchParams.get("platform"), "workbuddy")
        return reply({ state: "sample", authUrl: "https://signin.example.invalid/login" })
      case "/v2/plugin/auth/token":
        return reply({ accessToken: "test-only", refreshToken: "synthetic", expiresIn: 3600 })
      case "/v2/plugin/login/account":
        return reply({ uid: "sample", type: "personal", nickname: "sample" })
      case "/billing/meter/get-user-resource-summary":
        assert.equal(init.method, "POST")
        return reply({ CreditGroups: [
          { Kind: "plan_base", CycleTotalCapacity: "100", CycleUsedCapacity: "40" },
          { Kind: "benefit", CycleTotalCapacity: "50", CycleUsedCapacity: "10" },
        ] })
      case "/billing/meter/get-user-resource-paid-packages":
      case "/billing/meter/get-user-resource-free-packages":
        return reply({ Accounts: [], TotalCount: 0 })
      case "/v3/config":
        return reply({ models: [], agents: [] })
      default:
        throw new Error("Unexpected request to " + url.pathname)
    }
  })
  const { auth } = await entry.WorkBuddyAuthPlugin({ client: {} })
  const page = await auth.methods[0].authorize()
  assert.equal(page.method, "auto")
  assert.equal(new URL(page.url).origin, "https://signin.example.invalid")
  const signedIn = await page.callback()
  assert.equal(signedIn.type, "success")
  const usage = await auth.usage(async () => ({ ...signedIn, type: "oauth" }))
  assert.equal(usage.error, undefined)
  assert.deepEqual(usage.windows.map((w) => [w.name, w.amount, w.limit]), [
    ["Credits", 40, 100], ["Extra credits", 10, 50], ["Total credits", 50, 150],
  ])
  assert.ok(requests.every(([origin]) => origin === "https://copilot.tencent.com"))
})
