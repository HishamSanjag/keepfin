// Colours come from the themes (packages/ui/styles/tokens.css and appearance.ts), so a colour written anywhere else in the
// screens would not follow them. This fails on a new one; the allow list below says why the few others stay.
import {readFileSync, readdirSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** `file`, and why it may hold raw colours. `match` narrows an entry to the lines that need it. */
const ALLOWED = [
  {file: 'packages/ui/styles/tokens.css', why: 'the tokens themselves'},
  {file: 'packages/ui/settings/storage/ProviderIcon.tsx', why: 'brand marks keep the colours of their brand'},
]

const HEX = /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi
// `rgb(var(--tint))` is a colour computed elsewhere, not one written here.
const FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*(?!(?:from )?var\(|\$\{)[^)]*\)?/gi
const CSS_NAME = /:[^;{}]*?(?<![-\w.])(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver)(?![-\w(])(?=[^;{}]*[;}])/gi
const CODE_NAME = /\b(?:color|background|backgroundColor|borderColor|fill|stroke|fillStyle|strokeStyle|shadowColor)\s*[:=]\s*\{?\s*['"`](white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver)['"`]/gi

function files(dir, keep, out = []) {
  for (const entry of readdirSync(path.join(root, dir), {withFileTypes: true})) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) files(rel, keep, out)
    else if (keep(entry.name)) out.push(rel)
  }
  return out
}

// Comments may name a colour; blanking them keeps the line numbers.
const blank = (text) => text.replace(/[^\n]/g, ' ')
const withoutComments = (text, css) =>
  css ? text.replace(/\/\*[\s\S]*?\*\//g, blank) : text.replace(/\/\*[\s\S]*?\*\/|(?<![:\\])\/\/.*$/gm, blank)

const problems = []
const found = [
  ...files('packages/ui/styles', (name) => name.endsWith('.css')),
  ...files('packages/ui', (name) => /\.tsx?$/.test(name) && !/\.(test|config)\.tsx?$/.test(name)),
]
for (const file of found) {
  const allowed = ALLOWED.filter((entry) => entry.file === file)
  if (allowed.some((entry) => !entry.match)) continue
  const css = file.endsWith('.css')
  const text = withoutComments(readFileSync(path.join(root, file), 'utf8'), css)
  const lines = text.split('\n')
  for (const pattern of [HEX, FUNCTION, css ? CSS_NAME : CODE_NAME]) {
    for (const match of text.matchAll(pattern)) {
      // a name match starts at its declaration's colon, so report the line the colour itself is on
      const at = pattern === CSS_NAME ? match.index + match[0].length : match.index
      const line = text.slice(0, at).split('\n').length
      if (allowed.some((entry) => entry.match.test(lines[line - 1]))) continue
      problems.push({file, line, text: lines[line - 1].trim()})
    }
  }
}

if (problems.length > 0) {
  problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  console.error(`Raw colours: ${problems.length}. Use a token from styles/tokens.css.\n${problems.map((p) => `${p.file}:${p.line}  ${p.text}`).join('\n')}`)
  process.exit(1)
}
console.log('Raw colours: ok')
