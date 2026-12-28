import { unstable_v2_authenticate as authenticate } from "@tencent-ai/agent-sdk"

// SDK 的登录接口没有取消参数。宿主退出时也要结束等待，关闭 SDK 子进程的输入。
process.stdin.once("end", () => process.exit(1))
process.stdin.resume()
const send = (data) => process.stdout.write(JSON.stringify(data) + "\n")
try {
  const result = await authenticate({
    environment: "internal",
    executable: process.execPath,
    onAuthUrl({ authUrl }) { send({ authUrl }) },
  })
  // 不跨进程传递 SDK 账号信息或令牌。
  send({ signedIn: !!result?.userinfo?.userId })
} catch (error) {
  send({ failed: true, type: error.type, name: error.name })
} finally {
  process.stdin.pause()
}
