// Keeps the layers apart (dev-docs/plans/PROJECT-STRUCTURE.md, "The rules every part follows"): the screens never reach into
// the engine, packages never reach into an app, only apps/desktop talks to Electron, and only the core
// adapters import the generated core bundle. Tests may use Node freely, so they are not checked.
import {readFileSync, readdirSync} from 'node:fs'
import {builtinModules} from 'node:module'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const NODE = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))
const SOURCE = /\.(ts|tsx|cts|mts)$/
const TEST = /\.(test|config)\.tsx?$/

/** Each rule: which files it covers, and what an import specifier (with the file's folder) must not be. */
const RULES = [
  {
    name: 'the screens (packages/ui) never import the engine, Electron or Node',
    covers: (file) => file.startsWith('packages/ui/'),
    forbidden: (spec, resolved) =>
      resolved?.startsWith('packages/engine/') || resolved?.startsWith('apps/') || spec === 'electron' || NODE.has(spec) ? true : false,
  },
  {
    name: 'shared code (packages/shared) never imports an app, the engine, the screens or Electron',
    covers: (file) => file.startsWith('packages/shared/'),
    forbidden: (spec, resolved) =>
      resolved?.startsWith('apps/') || resolved?.startsWith('packages/engine/') || resolved?.startsWith('packages/ui/') || spec === 'electron' ? true : false,
  },
  {
    name: 'the engine (packages/engine) never imports an app, the screens or Electron',
    covers: (file) => file.startsWith('packages/engine/'),
    forbidden: (spec, resolved) =>
      resolved?.startsWith('apps/') || resolved?.startsWith('packages/ui/') || spec === 'electron' || spec.startsWith('electron/') ? true : false,
  },
  {
    name: 'the server (apps/server) never imports Electron or the screens (packages/ui)',
    covers: (file) => file.startsWith('apps/server/'),
    forbidden: (spec, resolved) => spec === 'electron' || spec.startsWith('electron/') || resolved?.startsWith('packages/ui/') ? true : false,
  },
  {
    name: 'only the adapters in packages/shared/core import the generated core bundle (build/core-js)',
    covers: (file) => !file.startsWith('packages/shared/core/'),
    forbidden: (spec, resolved) => (resolved?.startsWith('build/core-js/') ? true : false),
  },
]

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm

function files(dir, out = []) {
  for (const entry of readdirSync(path.join(root, dir), {withFileTypes: true})) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) files(rel, out)
    else if (SOURCE.test(entry.name) && !TEST.test(entry.name)) out.push(rel)
  }
  return out
}

const problems = []
for (const file of ['apps/desktop', 'apps/server', 'packages'].flatMap((dir) => files(dir))) {
  const rules = RULES.filter((rule) => rule.covers(file))
  if (rules.length === 0) continue
  const text = readFileSync(path.join(root, file), 'utf8')
  for (const match of text.matchAll(IMPORT)) {
    const spec = match[1]
    const resolved = spec.startsWith('.')
      ? path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
      : undefined
    for (const rule of rules) {
      if (rule.forbidden(spec, resolved)) {
        const line = text.slice(0, match.index).split('\n').length
        problems.push(`${file}:${line}  imports '${spec}'  (rule: ${rule.name})`)
      }
    }
  }
}

if (problems.length > 0) {
  console.error(`Layer boundaries: ${problems.length} problem(s)\n${problems.join('\n')}`)
  process.exit(1)
}
console.log('Layer boundaries: ok')
