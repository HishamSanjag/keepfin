// Where a container folder really lives on the computer around it, read from the kernel's mount table (/proc/self/mountinfo).

export type HostFolder =
  /** A folder the person chose; exact is false when it sits on a disk mounted elsewhere, so only its path on that disk is known. */
  | {kind: 'folder'; path: string; exact: boolean}
  /** A volume Docker keeps in its own storage; anonymous ones have no name and are easy to lose. */
  | {kind: 'volume'; name?: string}
  /** Not mounted: the files live inside the container and go when it is replaced. */
  | {kind: 'container'}

type Mount = {device: string; root: string; point: string; type: string; source: string; options: string}

const unescape = (text: string) => text.replace(/\\([0-7]{3})/g, (_, octal: string) => String.fromCharCode(parseInt(octal, 8)))

function parse(mountinfo: string): Mount[] {
  const mounts: Mount[] = []
  for (const line of mountinfo.split('\n')) {
    const [left, right] = line.split(' - ')
    if (!right) continue
    const fields = left.split(' ')
    const [type, source, options = ''] = right.split(' ')
    if (fields.length < 5) continue
    mounts.push({device: fields[2], root: unescape(fields[3]), point: unescape(fields[4]), type, source: unescape(source), options})
  }
  return mounts
}

const WINDOWS_DRIVE = /^[A-Za-z]:\\$/
const VOLUME = /\/volumes\/([^/]+)\/_data$/

export function hostFolder(dir: string, mountinfo: string): HostFolder {
  const mounts = parse(mountinfo)
  // the last mount on a point is the one in effect
  const mount = mounts.filter((m) => m.point === dir).pop()
  if (!mount) return {kind: 'container'}
  const volume = VOLUME.exec(mount.root)
  if (volume) return /^[0-9a-f]{64}$/.test(volume[1]) ? {kind: 'volume'} : {kind: 'volume', name: volume[1]}
  // Docker Desktop on Windows shares a drive as 9p "drvfs"; the source is the drive, the root the path on it
  const drive = WINDOWS_DRIVE.test(mount.source) ? mount.source : /path=([A-Za-z]:\\)/.exec(mount.options)?.[1]
  if (drive) return {kind: 'folder', path: drive + mount.root.replace(/^\//, '').replace(/\//g, '\\'), exact: true}
  // Docker binds /etc/hosts from its own folder; on the same disk, and with that folder shown in full, the disk is the system disk and the path is exact
  const hosts = mounts.filter((m) => m.point === '/etc/hosts').pop()
  const exact = !!hosts && hosts.device === mount.device && hosts.root.startsWith('/var/lib/docker/')
  return {kind: 'folder', path: mount.root, exact}
}

export function describeHostFolder(folder: HostFolder): string {
  if (folder.kind === 'container') return 'inside the container only (not saved)'
  if (folder.kind === 'volume') return folder.name ? `Docker volume "${folder.name}"` : 'an unnamed Docker volume'
  return folder.exact ? folder.path : `${folder.path} (on its own disk)`
}
