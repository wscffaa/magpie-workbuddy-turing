import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { posix } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const root = new URL("../", import.meta.url)
const read = name => readFileSync(new URL(name, root), "utf8")
const json = name => JSON.parse(read(name))
const name = "magpie-workbuddy-turing"
const skill = `./skills/${name}`

test("agent skill has valid folded frontmatter and covers the cross-host installation modes", () => {
  const document = read(`${skill}/SKILL.md`).replace(/\r\n/g, "\n")
  // This skill uses a fixed two-field YAML schema with a folded description.
  const frontmatter = /^---\nname: ([a-z0-9-]+)\ndescription: >-\n((?: {2}\S[^\n]*\n)+)---\n/.exec(document)
  assert.ok(frontmatter, "expected a name and a non-empty folded description")
  assert.equal(frontmatter[1], name)
  assert.match(frontmatter[2], /Install, configure, verify, or troubleshoot.*WorkBuddy CN/)
  for (const term of ["macOS", "WSL2", "wine64", "Linux `arm64`", "container", "Windows", "WORKBUDDY_DEVICE_TOKEN_FILE", "WORKBUDDY_APP_PATH", "WORKBUDDY_TURING_SHIM_DIR"]) {
    assert.ok(document.includes(term), `skill missing ${term}`)
  }
  assert.doesNotMatch(document, /\/Users\//)
})

test("Claude manifests agree with npm version, public owner, and skill path", () => {
  const { version } = json("package.json")
  const manifest = json(".claude-plugin/plugin.json")
  const marketplace = json(".claude-plugin/marketplace.json")
  assert.equal(marketplace.plugins.length, 1)
  assert.equal(marketplace.metadata.version, version)
  assert.match(marketplace.name, /^[a-z0-9-]+$/)
  assert.match(marketplace.owner.email, /^[^\s@]+@users\.noreply\.github\.com$/)
  assert.equal(marketplace.plugins[0].source, "./")
  for (const plugin of [manifest, ...marketplace.plugins]) {
    assert.equal(plugin.name, name)
    assert.doesNotMatch(plugin.name, /^claude-/)
    assert.equal(plugin.version, version)
    assert.deepEqual(plugin.author, marketplace.owner)
    assert.deepEqual(plugin.skills, [skill])
  }
})

test("Claude icon is a 512 × 512 PNG", () => {
  const icon = readFileSync(new URL(".claude-plugin/icon.png", root))
  assert.ok(icon.length > 33)
  assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a")
  assert.equal(icon.readUInt32BE(8), 13)
  assert.equal(icon.toString("ascii", 12, 16), "IHDR")
  assert.equal(icon.readUInt32BE(16), 512)
  assert.equal(icon.readUInt32BE(20), 512)
})

test("npm archive contains every relative runtime dependency and no native binaries", () => {
  const args = ["pack", "--dry-run", "--json", "--ignore-scripts", "--offline", "--no-update-notifier"]
  const options = { cwd: fileURLToPath(root), encoding: "utf8", timeout: 30_000 }
  const output = process.env.npm_execpath
    ? execFileSync(process.execPath, [process.env.npm_execpath, ...args], options)
    : process.platform === "win32"
      ? execFileSync("cmd.exe", ["/d", "/c", "npm", ...args], options)
      : execFileSync("npm", args, options)
  const [archive] = JSON.parse(output)
  const paths = archive.files.map(file => file.path)
  const files = new Set(paths)
  const runtimeEntries = ["index.mjs", "opencode.mjs", "opencode2.mjs", "turing-token.mjs", "turing-worker.cjs", "windows-client.mjs"]
  for (const file of runtimeEntries) assert.ok(files.has(file), `missing runtime entry ${file}`)
  assert.deepEqual(paths.filter(file => /\.(node|dll|dylib|exe)$/i.test(file)), [])

  // Cover literal ESM imports/re-exports, require(), and URL-based worker paths.
  const relativeImport = /(?:\bfrom\s*|\bimport\s*|\b(?:require|import|new URL)\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g
  for (const file of paths.filter(path => /\.(?:mjs|cjs|js)$/.test(path))) {
    for (const [, specifier] of read(file).matchAll(relativeImport)) {
      const target = posix.join(posix.dirname(file), specifier)
      assert.ok(files.has(target), `${file} imports ${specifier}, missing ${target} from npm archive`)
    }
  }
})
