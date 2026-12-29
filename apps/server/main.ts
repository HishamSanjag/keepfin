// The Keepfin Server entry: plain Node in a container. Environment: KEEPFIN_CONFIG (/config), KEEPFIN_MEDIA (/media), PORT (8420),
// KEEPFIN_TRUST_PROXY (comma list of proxy addresses), KEEPFIN_UPLOAD_LIMIT_GB (biggest browser upload, 20),
// KEEPFIN_LOG_LEVEL (error, warn, info, debug; info) and KEEPFIN_LOG_FORMAT (json for one object per line). `node server.js reset-password <name>` is the owner's way back in.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import pkg from '../../package.json' with {type: 'json'}
import {startHost, type Host} from '../../packages/engine/host.js'
import {People} from './people/registry.js'
import {Accounts} from './accounts.js'
import {banner, notSaved} from './banner.js'
import {describeHostFolder, hostFolder, type HostFolder} from './hostPaths.js'
import {runCommand} from './cli.js'
import {ActivityLog} from './activity-log.js'
import {Devices} from './devices.js'
import {createServer} from './http.js'
import {errorText, loggerFromEnv} from './log.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Primary} from './primary.js'
import {Sessions} from './sessions.js'
import {setupCodeFor} from './setup-code.js'
import {Throttle} from './throttle.js'
import {PlaybackStore} from './stream/settings.js'
import {SignInPolicy} from './signin-policy.js'
import {StreamService} from './stream/service.js'
import {Uploads} from './uploads.js'

const version: string = pkg.version
const config = path.resolve(process.env.KEEPFIN_CONFIG || '/config')
const media = path.resolve(process.env.KEEPFIN_MEDIA || '/media')
const dataDir = path.join(config, 'server')
const log = loggerFromEnv()

function ensureWritable(dir: string, what: string) {
  try {
    fs.mkdirSync(dir, {recursive: true})
    const probe = path.join(dir, `.write-test-${process.pid}`)
    fs.writeFileSync(probe, '')
    fs.rmSync(probe)
  } catch {
    throw new Error(`Keepfin cannot write to the ${what} folder (${dir}). Check that the folder is mounted and that its owner is the user Keepfin runs as.`)
  }
}

/** A console command (`docker exec`) runs as root: what it writes must still belong to the server's own user. */
function becomeServerUser() {
  if (process.getuid?.() !== 0) return
  process.setgroups?.([])
  process.setgid?.(Number(process.env.PGID ?? 1000))
  process.setuid?.(Number(process.env.PUID ?? 1000))
}

async function run() {
  if (process.argv.length > 2) becomeServerUser()
  ensureWritable(config, 'config')
  ensureWritable(dataDir, 'config')
  const accounts = new Accounts({dir: dataDir})
  const sessions = new Sessions({dir: dataDir})
  const primary = new Primary(dataDir)
  primary.resolve(accounts)
  const people = new People({dir: path.join(config, 'people')})

  // apps sign in as a person and sync that person's library; removing the person ends their devices at once
  const devices = new Devices({dir: dataDir, mirror: path.join(media, '.keepfin', 'revoked-devices.json')})
  const command = await runCommand(process.argv.slice(2), {accounts, sessions, devices})
  if (command) {
    for (const line of command) console.log(line)
    return
  }

  ensureWritable(media, 'media')
  await ensureMediaFolder({config, media, version})

  let web: ReturnType<typeof createServer> | undefined
  let host: Host | undefined
  let stopping = false
  let stopSweeping = () => {}
  const stop = async (code: number) => {
    if (stopping) return
    stopping = true
    setTimeout(() => process.exit(code || 1), 15_000).unref()
    try {
      stopSweeping()
      await web?.close()
      await host?.close()
      people.closeAll()
    } catch (error) {
      log.error('server', `did not stop cleanly: ${errorText(error)}`)
    }
    process.exit(code)
  }
  process.on('SIGTERM', () => void stop(0))
  process.on('SIGINT', () => void stop(0))
  process.on('unhandledRejection', (error) => log.error('server', `unhandled error: ${errorText(error)}`))
  process.on('uncaughtException', (error) => log.error('server', `unexpected error: ${errorText(error)}`))

  // Events before the web layer exists are dropped; the activity log also reads them to report what downloads did.
  const personName = (id: string) => accounts.get(id)?.name ?? 'someone'
  const activity = new ActivityLog(log, (owner) => personName(owner ?? primary.get() ?? ''))
  const playback = new PlaybackStore(dataDir)
  const signInPolicy = new SignInPolicy(dataDir)
  host = await startHost(serverPlatform({config, media, version, exit: () => void stop(0)}), (event, to) => {
    activity.observe(event)
    web?.push(event, to)
  }, {
    playback: (deps) => new StreamService({...deps, dir: path.join(config, 'cache', 'transcode'), limits: playback.limits, logger: log}),
    // before setup nobody can ask for anything, so the placeholder is never used
    primaryPersonId: () => primary.get() ?? 'local',
    people,
    libraries: {registryFile: path.join(dataDir, 'libraries.json')},
    knownPerson: (id) => !!accounts.get(id),
    personName: (id) => accounts.get(id)?.name,
    audit: (line) => log.info('library', line),
    limitOf: (id) => accounts.get(id)?.storageLimit,
    sharedSignIns: () => signInPolicy.membersMayUseServer(),
    log: (level, area, line) => log[level](area, line),
  })
  activity.seed(host.snapshot().jobs)
  // the reset-password command runs beside this process: take in what it changed
  for (const [name, store] of Object.entries({accounts, sessions, devices})) {
    const file = path.join(dataDir, `${name}.json`)
    fs.watchFile(file, {interval: 2000, persistent: false}, (now) => {
      if (!now.size) return // gone or unreadable: keep what is in memory
      try {
        const changed = store.reload()
        if (changed?.length) log.info('people', `password reset from the console for ${changed.map((who) => `"${who}"`).join(', ')}`)
      } catch (error) {
        log.error('server', `${name}.json changed and could not be read again: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
  }
  const forgetPerson = host.forgetPerson
  host.forgetPerson = async (id) => {
    const revoked = devices.revokePerson(id)
    if (revoked) log.info('auth', `revoked ${revoked} device(s) of a removed person`)
    await forgetPerson(id)
  }
  const limitGb =Number(process.env.KEEPFIN_UPLOAD_LIMIT_GB)
  const uploads = new Uploads({dir: path.join(dataDir, 'uploads'), host, mediaRoot: media, logger: log, personName, limitBytes: limitGb > 0 ? limitGb * 1024 ** 3 : undefined})
  stopSweeping = uploads.startSweeping()
  const port = Number(process.env.PORT) || 8420
  const trustProxy = (process.env.KEEPFIN_TRUST_PROXY ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const setupCode = setupCodeFor(accounts.needsSetup())
  if (setupCode) log.info('server', `First run: open the page and enter the setup code ${setupCode}`)
  web = createServer({
    host,
    accounts,
    sessions,
    devices,
    sync: host.sync,
    jobs: host.jobs,
    primary,
    people,
    throttle: new Throttle(),
    playback,
    signInPolicy,
    uploads,
    dataDir,
    webRoot: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web'),
    trustProxy,
    version,
    mediaRoot: media,
    setupCode,
    logger: log,
  })
  await new Promise<void>((resolve, reject) => {
    web!.server.once('error', reject)
    web!.server.listen(port, () => resolve())
  })
  host.start()
  log.info('server', `Keepfin Server ${version} listening on :${port}`)
  announce(port, setupCode)
}

/** The startup block for people reading the log, and a warning for folders whose files would not survive the container. */
function announce(port: number, setupCode: string | undefined) {
  let mountinfo: string | undefined
  try {
    mountinfo = fs.readFileSync('/proc/self/mountinfo', 'utf8')
  } catch {
    // not Linux (a developer's own computer): the paths are already the real ones
  }
  const where = (dir: string): HostFolder => (mountinfo === undefined ? {kind: 'folder', path: dir, exact: true} : hostFolder(dir, mountinfo))
  const info = {version, port, setupCode, uid: process.getuid?.(), gid: process.getgid?.(), config: {inside: config, host: where(config)}, media: {inside: media, host: where(media)}, color: !process.env.NO_COLOR}
  for (const [name, folder] of [['media', info.media], ['config', info.config]] as const) {
    if (notSaved(folder.host)) log.warn('server', `the ${name} folder (${folder.inside}) is ${describeHostFolder(folder.host)}; mount a folder there to keep its files`)
    else log.info('server', `${name} folder: ${describeHostFolder(folder.host)}`)
  }
  if ((process.env.KEEPFIN_LOG_FORMAT ?? '').trim().toLowerCase() !== 'json') process.stdout.write(`${banner(info).join('\n')}\n`)
}

run().catch((error) => {
  log.error('server', error instanceof Error ? error.message : String(error))
  process.exit(1)
})
