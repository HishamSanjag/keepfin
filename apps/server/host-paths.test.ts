import assert from 'node:assert/strict'
import test from 'node:test'
import {banner, plainLogo} from './banner.js'
import {describeHostFolder, hostFolder} from './hostPaths.js'
import {LOGO_ART} from './logoArt.generated.js'

const HOSTS_ON_SYSTEM_DISK = '500 457 8:32 /var/lib/docker/containers/c5cb/hosts /etc/hosts rw,relatime - ext4 /dev/sdc rw\n'

test('Docker Desktop on Windows: the folder is the drive plus its path', () => {
  const info = '467 457 0:70 /dev/yoinks-studio/build/server-data/media /media rw,noatime - 9p F:\\134 rw,aname=drvfs;path=F:\\;uid=0\n'
  assert.deepEqual(hostFolder('/media', info), {kind: 'folder', path: 'F:\\dev\\yoinks-studio\\build\\server-data\\media', exact: true})
})

test('Linux: a folder on the system disk is shown exactly; one on another disk says so', () => {
  const same = HOSTS_ON_SYSTEM_DISK + '501 457 8:32 /home/keepfin/keepfin/media /media rw,relatime - ext4 /dev/sdc rw\n'
  assert.deepEqual(hostFolder('/media', same), {kind: 'folder', path: '/home/keepfin/keepfin/media', exact: true})
  const other = HOSTS_ON_SYSTEM_DISK + '501 457 8:48 /media /media rw,relatime - ext4 /dev/sdd rw\n'
  assert.equal(describeHostFolder(hostFolder('/media', other)), '/media (on its own disk)')
})

test('spaces in a path come back from the escaped form', () => {
  const info = HOSTS_ON_SYSTEM_DISK + '501 457 8:32 /srv/my\\040music /media rw - ext4 /dev/sdc rw\n'
  assert.equal(describeHostFolder(hostFolder('/media', info)), '/srv/my music')
})

test('Docker volumes and a missing mount are told apart', () => {
  const anonymous = `502 457 8:32 /var/lib/docker/volumes/${'a'.repeat(64)}/_data /config rw - ext4 /dev/sdc rw\n`
  assert.deepEqual(hostFolder('/config', anonymous), {kind: 'volume'})
  const named = '502 457 8:32 /var/lib/docker/volumes/keepfin-config/_data /config rw - ext4 /dev/sdc rw\n'
  assert.equal(describeHostFolder(hostFolder('/config', named)), 'Docker volume "keepfin-config"')
  assert.deepEqual(hostFolder('/media', HOSTS_ON_SYSTEM_DISK), {kind: 'container'})
})

test('the banner shows the name, the address, the setup code, the real folders, and warns about unsaved ones', () => {
  const text = banner({
    version: '1.2.0', port: 8420, setupCode: 'x52vtnvk', uid: 1000, gid: 1000,
    config: {inside: '/config', host: {kind: 'volume'}},
    media: {inside: '/media', host: {kind: 'folder', path: '/home/keepfin/keepfin/media', exact: true}},
  }).join('\n')
  for (const part of ['Keepfin Server 1.2.0', 'http://localhost:8420', 'x52vtnvk', '/home/keepfin/keepfin/media', 'user 1000, group 1000', '- ./config:/config']) assert.ok(text.includes(part), part)
  assert.ok(!text.includes('- ./media:/media'))
})

test('the banner shows the logo in colour, and in plain dots when colour is off', () => {
  const info = {version: '1.2.0', port: 8420, config: {inside: '/config', host: {kind: 'volume'} as const}, media: {inside: '/media', host: {kind: 'volume'} as const}}
  const colour = banner({...info, color: true}).join('\n')
  assert.ok(colour.includes('\x1b[38;2;'), 'colour escapes')
  const plain = banner(info).join('\n')
  assert.ok(!plain.includes('\x1b['), 'no escapes without colour')
  assert.match(plain, /[⠁-⣿]/, 'the same dots')
  assert.ok(LOGO_ART.length >= 12 && LOGO_ART.length <= 22, `${LOGO_ART.length} lines`)
  // each line fits a wide terminal
  for (const line of plainLogo()) assert.ok(line.length <= 100, `${line.length} columns`)
})
