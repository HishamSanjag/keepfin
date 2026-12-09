// The block the server prints when it starts: who it is, where to open it, the setup code and where its files are.
import {describeHostFolder, type HostFolder} from './hostPaths.js'
import {LOGO_ART} from './logoArt.generated.js'

/** The logo without its colour escapes, for NO_COLOR. */
export const plainLogo = () => LOGO_ART.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ''))

export type BannerInfo = {
  version: string
  port: number
  setupCode?: string
  uid?: number
  gid?: number
  config: {inside: string; host: HostFolder}
  media: {inside: string; host: HostFolder}
  /** The logo in colour; off with NO_COLOR, which gets the same dots in the terminal's own colour. */
  color?: boolean
}

const DOCS = 'https://github.com/HishamSanjag/keepfin/blob/main/docs/server.md'

/** True when a folder's files would be lost or hard to find, so the banner warns about it. */
export const notSaved = (folder: HostFolder) => folder.kind !== 'folder'

export function banner(info: BannerInfo): string[] {
  const rule = `  ${'-'.repeat(62)}`
  const row = (label: string, value: string) => `  ${label.padEnd(12)}${value}`
  const lines = ['', ...(info.color ? LOGO_ART : plainLogo()).map((line) => `  ${line}`), '', `  Keepfin Server ${info.version}`, rule]
  lines.push(row('Open', `http://localhost:${info.port}`), row('', `http://<this computer's address>:${info.port}`))
  if (info.setupCode) lines.push(row('Setup code', `${info.setupCode}   enter it on the page to create the owner account`))
  else lines.push(row('Sign in', 'the owner account is set up'))
  lines.push(rule)
  // outside a container the two paths are the same: say it once
  const folder = ({inside, host}: BannerInfo['media']) => {
    const where = describeHostFolder(host)
    return where === inside ? where : `${where}   (${inside} in the container)`
  }
  lines.push(row('Media', folder(info.media)))
  lines.push(row('Settings', folder(info.config)))
  if (info.uid !== undefined) lines.push(row('Runs as', `user ${info.uid}, group ${info.gid ?? info.uid}   (PUID and PGID)`))
  lines.push(rule)
  for (const [name, folder] of [['media', info.media], ['config', info.config]] as const) {
    if (!notSaved(folder.host)) continue
    lines.push(`  ! The ${name} folder is not a folder you chose, so its files are lost or hard to find when the container is replaced.`)
    lines.push(`    In compose.yaml, under volumes:, add  - ./${name}:${folder.inside}`)
  }
  lines.push(row('Logs', 'docker compose logs -f'), row('Guide', DOCS), '')
  return lines
}
