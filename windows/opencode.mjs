import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { unstable_v2_createSession } from "@tencent-ai/agent-sdk"
import { createProvider } from "./provider.mjs"

const worker = fileURLToPath(new URL("./login-worker.mjs", import.meta.url))

function authenticate({ executable, env, signal, onAuthUrl }) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [worker], {
      windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, ...env }, signal,
    })
    child.once("error", reject)
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    lines.on("line", (line) => {
      try {
        const event = JSON.parse(line)
        if (event.failed) reject(event)
        else if ("authUrl" in event) onAuthUrl(event)
        else if (event.signedIn === true) resolve(event)
        else reject(new Error("Missing SDK account"))
      } catch (error) {
        child.kill()
        reject(error)
      }
    })
    // 进程异常退出且没发终态时，不能让登录按钮一直等待。
    child.once("close", () => reject({ name: "CLIStartupError" }))
  })
}

// Magpie 会把入口导出的每个函数都当成独立插件。
export const WorkBuddyWinPlugin = async () => createProvider({
  authenticate,
  createSession: unstable_v2_createSession,
})
