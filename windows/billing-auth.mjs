import { spawn } from "node:child_process"
import { join } from "node:path"

// 仅保护本插件在登录回调中获得的账单授权。密钥由当前 Windows 用户的 DPAPI 管理。
// 不把授权放到命令行、环境变量或临时文件中。
function dpapi(action, input, signal) {
  const exe = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())",
    "$purpose = [Text.Encoding]::UTF8.GetBytes('magpie-workbuddy-win/billing/v1')",
    "$result = [Security.Cryptography.ProtectedData]::" + action + "($bytes, $purpose, 'CurrentUser')",
    "[Console]::Out.Write([Convert]::ToBase64String($result))",
  ].join("\n")
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ["-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal,
    })
    let output = ""
    child.on("error", reject)
    child.stdin.on("error", reject)
    child.stdout.setEncoding("ascii")
    child.stdout.on("data", (s) => { output += s })
    child.once("close", (code) => {
      if (code === 0 && output) resolve(output)
      else reject(new Error("Windows data protection failed"))
    })
    child.stdin.end(input)
  })
}

export function protectBilling({ userId, token, enterpriseId }) {
  if (!userId || !token) throw new Error("Missing billing authorization")
  const payload = JSON.stringify({ uid: userId, access: token, enterpriseId })
  return dpapi("Protect", Buffer.from(payload).toString("base64"))
}

export async function openBilling(encrypted, signal) {
  const payload = await dpapi("Unprotect", encrypted, signal)
  const account = JSON.parse(Buffer.from(payload, "base64").toString("utf8"))
  if (!account?.uid || !account.access) throw new Error("Invalid billing authorization")
  return account
}
