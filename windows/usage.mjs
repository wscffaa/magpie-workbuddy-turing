import { openBilling } from "./billing-auth.mjs"

// 与根目录 index.mjs 中的 planCodes、kindsOf 和 usageOf 保持一致。
// 腾讯同时返回分组和套餐明细时，这两组数据指向同一笔积分。
const BASE_CODES = new Set([
  "TCACA_code_002_AkiJS3ZHF5", "TCACA_code_005_maRGyrHhw1", "TCACA_code_003_FAnt7lcmRT",
  "TCACA_code_023_4xbGhMrE6q", "TCACA_code_026_BaESVICNoi", "TCACA_code_027_0FCGVA6vSa",
  "TCACA_code_043_6oIkxT7Z0S", "TCACA_code_035_ArVxJcGDsm", "TCACA_code_039_KRcQj7wUat",
  "TCACA_code_040_mi9rCYg46x", "TCACA_code_008_cfWoLwvjU4",
])
const present = (v) => v != null && v !== ""
const compact = (n) => String(Number(n.toFixed(2)))

function capacity(value) {
  if (!present(value)) return 0
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() !== value)) throw new Error("Invalid credit value")
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error("Invalid credit value")
  return n
}

function creditWindow(name, amount, limit) {
  return {
    name, amount, limit, unit: "credits", used: 100 * amount / limit,
    display: compact(amount) + " / " + compact(limit),
  }
}

export function usageOf(summary) {
  const plan = { amount: 0, limit: 0 }
  const extra = { amount: 0, limit: 0 }
  let left = 0
  let prepaid = null
  const add = (part, row) => {
    const limit = capacity(row.CycleTotalCapacity)
    const amount = capacity(row.CycleUsedCapacity)
    part.limit += limit
    part.amount += amount
    if (limit > 0) {
      // 可用余额优先取服务端的剩余值，冻结积分不能按可用积分显示。
      left += Math.max(0, present(row.CycleRemainCapacity) ? capacity(row.CycleRemainCapacity) : limit - amount)
    }
  }
  const groups = (summary.CreditGroups ?? []).filter((g) => present(g?.CycleTotalCapacity))
  for (const g of groups) add(g.Kind === "plan_base" ? plan : extra, g)
  for (const p of summary.Packages ?? []) {
    if (present(p.CycleTotalCapacity)) {
      if (groups.length) continue
      const base = p.PackageCode && (p.PackageCode === summary.SubscriptionPackageCode || BASE_CODES.has(p.PackageCode))
      add(base ? plan : extra, p)
    } else if (present(p.CycleRemainCapacity)) {
      prepaid = (prepaid ?? 0) + capacity(p.CycleRemainCapacity)
    }
  }
  const windows = []
  const amount = plan.amount + extra.amount
  const limit = plan.limit + extra.limit
  if (plan.limit > 0 && extra.limit > 0) {
    windows.push({ ...creditWindow("Credits", plan.amount, plan.limit), aside: true })
    windows.push({ ...creditWindow("Extra credits", extra.amount, extra.limit), aside: true })
    windows.push(creditWindow("Total credits", amount, limit))
  } else if (limit > 0) {
    windows.push(creditWindow("Credits", amount, limit))
  }
  if (prepaid !== null && (!limit || prepaid > 0)) {
    windows.push({ name: "Prepaid credits", balance: prepaid, unit: "credits", display: compact(prepaid) + " credits" })
  }
  if (!windows.length) return null
  return {
    plan: summary.SubscriptionPackageName || (summary.IsPaidUser ? "Pro" : "Free plan"),
    balance: compact(left + (prepaid ?? 0)) + " 积分",
    windows,
  }
}

export function enterpriseUsageOf(data) {
  const limit = capacity(data.limitNum)
  if (limit <= 0) return null
  const amount = capacity(data.credit)
  const window = creditWindow("Credits", amount, limit)
  const date = (s) => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? Date.parse(s.replace(" ", "T") + "+08:00") : 0
  const reset = date(data.cycleResetTime)
  const start = date(data.cycleStartTime)
  if (reset > 0) window.resetsAt = new Date(reset).toISOString()
  if (reset > start && start > 0) window.span = (reset - start) / 1000
  return { plan: "Enterprise", balance: compact(Math.max(0, limit - amount)) + " 积分", windows: [window] }
}

async function meter(account, path, signal) {
  const headers = {
    "Content-Type": "application/json", Accept: "application/json", "Accept-Language": "zh",
    Authorization: "Bearer " + account.access, "X-User-Id": account.uid,
  }
  if (account.enterpriseId) {
    headers["X-Enterprise-Id"] = account.enterpriseId
    headers["X-Tenant-Id"] = account.enterpriseId
  }
  const response = await fetch("https://copilot.tencent.com/billing/meter/" + path, {
    method: "POST", headers, body: "{}", redirect: "error", signal,
  })
  if (!response.ok) throw Object.assign(new Error("Billing request failed"), { status: response.status })
  const body = await response.json()
  if (Number(body.code ?? 0) !== 0 || !body.data) throw new Error("Invalid billing response")
  return body.data
}

// 账单授权与当前的对话会话分开。额度读取失败不能让 Magpie 把可用的聊天账号下线。
export async function readUsage(auth, signal) {
  const failed = (error) => ({ error, signIn: "kept", windows: [] })
  if (!auth?.billing) return failed("请点一次“重新登录”以启用余额查询。")
  let account
  try {
    account = await openBilling(auth.billing, signal)
  } catch {
    signal?.throwIfAborted()
    return failed("无法在当前 Windows 账户读取账单授权，请重新登录。")
  }
  try {
    const timeout = AbortSignal.timeout(20000)
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
    const summary = await meter(account, "get-user-resource-summary", requestSignal)
    let out = usageOf(summary)
    if (!out && account.enterpriseId) {
      out = enterpriseUsageOf(await meter(account, "get-enterprise-user-usage", requestSignal))
    }
    return out ? { ...out, signIn: "kept" } : failed("账户没有返回积分明细。")
  } catch (error) {
    signal?.throwIfAborted()
    if (error.status === 401) return failed("账单授权已失效，请重新登录后刷新余额。")
    if (error.status === 429) return failed("余额查询过于频繁，请稍后刷新。")
    if (error.name === "TimeoutError") return failed("余额查询超时，请稍后刷新。")
    return failed(error.status ? "余额查询失败，HTTP " + error.status : "未能读取积分，请检查网络后刷新。")
  }
}
