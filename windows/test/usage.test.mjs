import assert from "node:assert/strict"
import test from "node:test"
import { openBilling, protectBilling } from "../billing-auth.mjs"
import { createProvider } from "../provider.mjs"
import { enterpriseUsageOf, readUsage, usageOf } from "../usage.mjs"

const credits = (Kind, total, used, remaining) => ({
  Kind, CycleTotalCapacity: total, CycleUsedCapacity: used, CycleRemainCapacity: remaining,
})
const summary = {
  CreditGroups: [credits("plan_base", "500", "470.25", "29.75"), credits("benefit", 125, 25, 100), credits("addon", "20", "10", "10")],
  Packages: [credits(null, 645, 505.25, 139.75)],
}
const windowsOnly = { skip: process.platform !== "win32" }

test("分组和明细同时存在时不重复累计，分项用完不代表总额度用完", () => {
  const out = usageOf(summary)
  assert.equal(out.balance, "139.75 积分")
  assert.deepEqual(out.windows.map((w) => [w.name, w.amount, w.limit, !!w.aside]), [
    ["Credits", 470.25, 500, true], ["Extra credits", 35, 145, true], ["Total credits", 505.25, 645, false],
  ])
  assert.equal(out.windows[2].used, 100 * 505.25 / 645)
})

test("没有分组时使用订阅套餐代码，服务端的可用余额优先于差值", () => {
  const out = usageOf({ SubscriptionPackageCode: "example", Packages: [
    { ...credits(null, 100, 80, 18), PackageCode: "example" },
    { ...credits(null, 40, 20), PackageCode: "other" },
  ] })
  assert.equal(out.balance, "38 积分")
  assert.equal(out.windows.length, 3)
  assert.equal(out.windows[0].limit, 100)
})

test("区分未知额度、零余额、预付积分和已用完的套餐", () => {
  assert.equal(usageOf({ TotalCredits: 777, Packages: [] }), null)
  assert.equal(usageOf({ Packages: [credits(null, "0", "0", 80)] }), null)
  const prepaid = usageOf({ Packages: [{ CycleRemainCapacity: "0" }] })
  assert.equal(prepaid.balance, "0 积分")
  assert.deepEqual(prepaid.windows, [{ name: "Prepaid credits", balance: 0, unit: "credits", display: "0 credits" }])
  const used = usageOf({ CreditGroups: [credits("plan_base", 500, 500, 0)] })
  assert.equal(used.balance, "0 积分")
  assert.equal(used.windows[0].used, 100)
  assert.throws(() => usageOf({ Packages: [credits(null, "invalid", 1)] }), /Invalid credit/)
})

test("企业额度按原项目以北京时间解释重置时间", () => {
  const out = enterpriseUsageOf({ limitNum: "200", credit: 50, cycleStartTime: "2026-09-01 00:00:00", cycleResetTime: "2026-10-01 00:00:00" })
  assert.equal(out.windows[0].resetsAt, "2026-09-30T16:00:00.000Z")
  assert.equal(out.windows[0].span, 30 * 86400)
  assert.equal(out.balance, "150 积分")
})

test("旧登录只提示补授权，不能触发登录、聊天或账单网络请求", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request") })
  const hooks = createProvider({})
  const old = await hooks.auth.usage(async () => ({ type: "oauth", source: "codebuddy-sdk" }))
  assert.match(old.error, /重新登录/)
  assert.equal(old.signIn, "kept")
  assert.deepEqual(old.windows, [])
  assert.equal(network.mock.callCount(), 0)
})

test("账单授权只经 Windows 当前用户保护，刷新时只请求原项目的账户汇总", windowsOnly, async (t) => {
  const billing = await protectBilling({ userId: "test-only", token: "unit-test-credential" })
  assert.equal(billing.includes("unit-test-credential"), false)
  const network = t.mock.method(globalThis, "fetch", async () => Response.json({ code: 0, data: summary }))
  const hooks = createProvider({})
  const result = await hooks.auth.usage(async () => ({ type: "oauth", source: "codebuddy-sdk", billing }))
  assert.equal(result.balance, "139.75 积分")
  assert.equal(network.mock.callCount(), 1)
  const [url, options] = network.mock.calls[0].arguments
  assert.equal(url, "https://copilot.tencent.com/billing/meter/get-user-resource-summary")
  assert.equal(options.method, "POST")
  assert.equal(options.redirect, "error")
  assert.equal(options.headers.Authorization, "Bearer unit-test-credential")
  assert.equal(options.headers["X-User-Id"], "test-only")
  assert.equal(options.headers["X-Device-Token"], undefined)
  assert.doesNotMatch(JSON.stringify(result), /unit-test-credential|test-only/)
})

test("个人汇总为空的企业账号再读取企业额度", windowsOnly, async (t) => {
  const billing = await protectBilling({ userId: "example", token: "test", enterpriseId: "test-team" })
  const network = t.mock.method(globalThis, "fetch", async (url) => {
    const data = url.endsWith("get-enterprise-user-usage") ? { limitNum: 40, credit: 10 } : { Packages: [] }
    return Response.json({ code: 0, data })
  })
  const out = await readUsage({ billing })
  assert.equal(out.balance, "30 积分")
  assert.equal(network.mock.callCount(), 2)
  assert.equal(network.mock.calls[1].arguments[1].headers["X-Enterprise-Id"], "test-team")
})

test("授权读取或账单接口失败时保持聊天连接，不向客户端泄露响应正文", windowsOnly, async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => new Response("private-data", { status: 401 }))
  const billing = await protectBilling({ userId: "example", token: "test" })
  const out = await readUsage({ billing })
  assert.match(out.error, /账单授权已失效/)
  assert.equal(out.signIn, "kept")
  assert.doesNotMatch(JSON.stringify(out), /private-data/)
  await assert.rejects(openBilling("not-base64"), /Windows data protection failed/)
  assert.equal(network.mock.callCount(), 1)
})
