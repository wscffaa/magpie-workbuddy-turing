import test from "node:test"
import assert from "node:assert/strict"
import { _internal as original } from "../index.mjs"
import { usageOf, enterpriseUsageOf } from "../windows/usage.mjs"

// Windows 包可单独安装。直接用原项目的计算结果校验，避免两边的额度口径漂移。
test("Windows credit windows match the CN provider for grouped and legacy billing summaries", () => {
  const row = (Kind, PackageCode, total, fraction) => ({
    Kind, PackageCode,
    CycleTotalCapacity: String(total),
    CycleUsedCapacity: String(total * fraction),
    CycleRemainCapacity: String(total - total * fraction),
  })
  for (const base of [0, 1, 500, 1000]) {
    for (const extra of [0, 0.15, 100]) {
      for (const fraction of [0, 0.15, 1]) {
        const groups = [row("plan_base", "base", base, fraction), row("benefit", "other", extra, fraction)]
        for (const prepaid of [undefined, 0, 13]) {
          for (const grouped of [false, true]) {
            const summary = {
              IsPaidUser: base > 500, SubscriptionPackageCode: "base",
              CreditGroups: grouped ? groups : [],
              Packages: [...groups, { CycleRemainCapacity: prepaid }],
            }
            const expected = original.usageOf(summary, undefined, original.SITES.workbuddy)
            const actual = usageOf(summary)
            assert.deepEqual(actual?.windows ?? [], expected.windows)
            if (actual) assert.equal(actual.plan, expected.plan)
          }
        }
      }
    }
  }
})

test("Windows and the original provider agree on enterprise cycle boundaries", () => {
  const data = { limitNum: "600", credit: "34.56", cycleStartTime: "2026-09-01 00:00:00", cycleResetTime: "2026-10-01 00:00:00" }
  assert.deepEqual(enterpriseUsageOf(data).windows[0], original.enterpriseUsageOf(data))
})
