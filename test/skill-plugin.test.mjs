import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, isAbsolute, join, posix, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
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

test("standalone skill links resolve inside the distributed skill or on the web", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "wb-standalone-skill-"))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const skillDir = join(temp, name)
  cpSync(new URL(skill, root), skillDir, { recursive: true })
  const skillFile = join(skillDir, "SKILL.md")
  const document = readFileSync(skillFile, "utf8")
  const links = [
    ...document.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g),
    ...document.matchAll(/^ {0,3}\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))/gm),
  ]
  for (const [, angled, bare] of links) {
    const link = angled ?? bare
    if (/^(?:https?:\/\/|#)/i.test(link)) continue
    const target = fileURLToPath(new URL(link, pathToFileURL(skillFile)))
    const portablePath = relative(skillDir, target)
    assert.ok(portablePath !== ".." && !portablePath.startsWith(`..${sep}`) && !isAbsolute(portablePath), `skill link escapes the distributed folder: ${link}`)
    assert.ok(existsSync(target), `missing standalone skill link target: ${link}`)
    const realTarget = relative(realpathSync(skillDir), realpathSync(target))
    assert.ok(realTarget !== ".." && !realTarget.startsWith(`..${sep}`) && !isAbsolute(realTarget), `skill link resolves outside the distributed folder: ${link}`)
  }
})

test("Bash installer adds the provider and self-tests the token file without local SDK setup", { skip: process.platform === "win32" }, (t) => {
  const fixture = realpathSync(mkdtempSync(join(tmpdir(), "wb-file-install-")))
  t.after(() => rmSync(fixture, { recursive: true, force: true }))
  const checkout = join(fixture, "provider checkout")
  const bin = join(fixture, "bin")
  const tokenFile = join(fixture, "device token.txt")
  const received = join(fixture, "magpie-args")
  for (const dir of ["scripts", "shim", "test"]) mkdirSync(join(checkout, dir), { recursive: true })
  mkdirSync(bin)
  for (const file of ["install.sh", "turing-token.mjs", "windows-client.mjs", "shim/sdk.cjs", "test/test-turing.mjs"]) {
    copyFileSync(new URL(file, root), join(checkout, file))
  }
  writeFileSync(join(checkout, "scripts", "setup-shim.sh"), "echo 'unexpected SDK setup' >&2\nexit 97\n")
  writeFileSync(join(bin, "magpie"), `#!/bin/sh
if [ "$1 $2" = 'plugin --help' ]; then
  echo 'plugin add --yes'
else
  printf '%s\\n' "$@" > "$WB_TEST_MAGPIE_ARGS"
fi
`, { mode: 0o700 })
  writeFileSync(tokenFile, "v3:" + "F".repeat(1050), { mode: 0o600 })
  const run = spawnSync("/bin/bash", [join(checkout, "install.sh")], {
    cwd: fixture,
    encoding: "utf8",
    timeout: 15_000,
    env: {
      PATH: [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter),
      WORKBUDDY_DEVICE_TOKEN_FILE: tokenFile,
      WB_TEST_MAGPIE_ARGS: received,
    },
  })
  assert.ifError(run.error)
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /External token-file mode: skipping local SDK shim setup/)
  assert.deepEqual(readFileSync(received, "utf8").trimEnd().split("\n"), ["plugin", "add", "--yes", realpathSync(checkout)])
  const selfTest = JSON.parse(run.stdout.trimEnd().split("\n").at(-1))
  assert.equal(selfTest.ok, true)
  assert.equal(selfTest.mode, "file")
  assert.equal(selfTest.tokenLen, 1053)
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
  const runtimeEntries = ["index.mjs", "opencode.mjs", "opencode2.mjs", "turing-token.mjs", "turing-worker.cjs", "windows-client.mjs", "scripts/configure-magpie.mjs"]
  for (const file of runtimeEntries) assert.ok(files.has(file), `missing runtime entry ${file}`)
  for (const file of readdirSync(new URL("../examples/magpie", import.meta.url))) {
    assert.ok(files.has(`examples/magpie/${file}`), `missing config example ${file}`)
  }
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
