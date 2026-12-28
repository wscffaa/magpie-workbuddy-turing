import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js"

const PREFIX = "mcp__mp__"

// 将客户端的 JSON Schema 原样交给 SDK，不把工具名解析成可执行文件或本地函数。
export function clientTools({ tools = [], tool_choice: choice = "auto" }) {
  if (choice === "none") return { required: false }
  if (!Array.isArray(tools)) return null
  const forced = choice?.type === "function" ? choice.function?.name : null
  if (!forced && choice !== "auto" && choice !== "required") return null
  const definitions = []
  const names = new Map()
  for (const t of tools) {
    const f = t?.function
    if (t?.type !== "function" || typeof f?.name !== "string" || !/^[\w-]{1,64}$/.test(f.name)) return null
    if (forced && f.name !== forced) continue
    const inputSchema = f.parameters ?? { type: "object", properties: {} }
    if (inputSchema.type !== "object" || names.has(PREFIX + f.name)) return null
    names.set(PREFIX + f.name, f.name)
    definitions.push({ name: f.name, description: f.description, inputSchema })
  }
  const required = !!forced || choice === "required"
  if (!definitions.length) return required ? null : { required: false }

  const instance = new McpServer({ name: "mp", version: "1.0.0" }, { capabilities: { tools: {} } })
  instance.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions }))
  // 这个进程内的服务只列出定义。即使 SDK 发来执行请求，也不在插件里执行任何操作。
  instance.server.setRequestHandler(CallToolRequestSchema, async () => ({
    isError: true, content: [{ type: "text", text: "Tools are executed only by the requesting client." }],
  }))
  return { required, names, servers: { mp: { name: "mp", type: "sdk", instance } } }
}

export function clientCalls(blocks, tools) {
  return blocks.filter((block) => block.type === "tool_use").map((block) => {
    const name = tools.names?.get(block.name)
    if (!name || !block.id || !block.input || typeof block.input !== "object" || Array.isArray(block.input)) {
      throw new Error("Unexpected SDK tool call")
    }
    return { id: block.id, type: "function", function: { name, arguments: JSON.stringify(block.input) } }
  })
}
