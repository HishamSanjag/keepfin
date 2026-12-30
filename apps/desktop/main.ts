import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  session,
  shell,
  Notification,
  nativeImage,
  Menu,
  safeStorage,
  screen,
  systemPreferences,
} from 'electron'
import fs from 'node:fs/promises'
import {existsSync, copyFileSync, readFileSync} from 'node:fs'
import {applyAppIcon, shortcutCandidates, type ShortcutFields} from './appIcon.js'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import electronUpdater from 'electron-updater'
import {windowsMetered} from '../../packages/engine/remoteJobs.js'
import {DesktopUpdates, handFile, updateMode} from './updates.js'
import {macMenu} from './macMenu.js'
import {frameOptions, keepFrame, placeOn, readFrameFile, readLook} from './windowFrame.js'
import {boundedThumbnail} from '../../packages/engine/thumbnail-image.js'
import {audioExtensions, imageExtensions, MEDIA_SCHEME, videoExtensions} from '../../packages/shared/library.js'
import {safeStorageBox} from '../../packages/engine/cloud/accounts.js'
import {signInWindows} from '../../packages/engine/signin/window.js'
import {windowsFirewall} from '../../packages/engine/net/firewall.js'
import {startHost, type Caller, type Host} from '../../packages/engine/host.js'
import type {Platform} from '../../packages/engine/platform.js'
import type {PushEvent, Request} from '../../packages/shared/contracts.js'

const here = path.dirname(fileURLToPath(import.meta.url))
// The desktop app has one person, who owns everything.
const LOCAL: Caller = {personId: 'local', role: 'owner'}
// The side-by-side test build (npm run desktop:test-build): its own id, profile and Keepfin folder, and it never updates itself.
const testEdition = (() => {
  try {
    return JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')).keepfinEdition === 'test'
  } catch {
    return false
  }
})()
if (testEdition) process.env.KEEPFIN_FOLDER_NAME = 'Keepfin Test'
// Development runs use their own id so Windows never caches Electron's icon for the installed app.
if (process.platform === 'win32') app.setAppUserModelId(testEdition ? 'app.keepfin.desktop.test' : app.isPackaged ? 'app.keepfin.desktop' : 'app.keepfin.desktop.dev')
// Preserve the previous desktop profile after the product/package rename.
if (!process.argv.some((argument) => argument.startsWith('--user-data-dir='))) {
  app.setPath('userData', path.join(app.getPath('appData'), testEdition ? 'Keepfin Test' : 'Keepfin'))
}
let host: Host | undefined
let window: BrowserWindow
let frame: ReturnType<typeof keepFrame> | undefined
/** The layout is designed down to 560 px of app width (window ÷ UI scale; dev-docs/plans/DESKTOP-WIDTHS.md), so the window never gets narrower. */
const MIN_LAYOUT_WIDTH = 560
const MIN_WINDOW_HEIGHT = 640
function keepLayoutWidth(scale: number) {
  if (!window || window.isDestroyed()) return
  const frame = window.getSize()[0] - window.getContentSize()[0]
  const area = screen.getDisplayMatching(window.getBounds()).workAreaSize.width
  const width = Math.min(area, Math.ceil((MIN_LAYOUT_WIDTH * scale) / 100) + frame)
  window.setMinimumSize(width, MIN_WINDOW_HEIGHT)
  // A larger scale in a narrow window: widen it to the new minimum (Windows applies the minimum only on the next resize).
  if (!window.isMaximized() && !window.isFullScreen() && window.getSize()[0] < width) window.setSize(width, window.getSize()[1])
}
// Windows: in a window that is not maximized, Chromium's DirectComposition presenter stopped showing page updates over a playing
// video (the player's controls froze hidden or visible until something else repainted). The owner's A/B test (2026-10-24): without
// DirectComposition the bug is gone; without the video overlay or without vsync it stays. GPU compositing remains on; frames go
// to an ordinary swap chain instead.
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-direct-composition')
// Must run before the app is ready: media elements need a streaming, CORS-enabled, secure scheme.
protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: {standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true},
  },
])

const push = (event: PushEvent) => {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('keepfin:push', event)
}

function showWindow() {
  if (!window || window.isDestroyed()) return
  window.show()
  window.focus()
}
/** Shows the window and tells it something. */
function reveal(event: PushEvent) {
  showWindow()
  push(event)
}
// A Mac app keeps running when its window is closed, so the window is only hidden there: music plays on and the Dock shows progress.
let quitting = false
function hideOnClose(target: BrowserWindow) {
  target.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    if (!target.isFullScreen()) return target.hide()
    // hiding a full-screen window leaves a black screen behind
    target.once('leave-full-screen', () => target.hide())
    target.setFullScreen(false)
  })
  // the setup screen can refuse to close while it works: Keepfin then goes on, and closing hides again
  target.webContents.on('will-prevent-unload', () => {
    quitting = false
  })
}

// Tests that start the real app give it folders of their own, so nothing of theirs lands in the person's Music or Videos.
const testFolders = process.env.KEEPFIN_USER_FOLDERS
const userFolder = (name: 'music' | 'videos' | 'downloads' | 'home') => (testFolders ? path.join(testFolders, name) : app.getPath(name))

/** Everything the host takes from Electron. */
function electronPlatform(): Platform {
  const userData = app.getPath('userData')
  const delivered = new Set<Notification>()
  const icon = path.join(here, '../web/icon.png')
  // Windows app icon (Settings -> Appearance): the saved variant on the window and Keepfin's own shortcuts.
  // Windows keeps the old icon in taskbar pins and Start, so choosing an icon is not offered there any more.
  const applyIcon = (changed: boolean) => {
    if (process.platform !== 'win32') return undefined
    try {
      const iconsDir = app.isPackaged ? path.join(process.resourcesPath, 'app-icons') : path.join(app.getAppPath(), 'resources', 'app-icons')
      const manifest = JSON.parse(readFileSync(path.join(iconsDir, 'index.json'), 'utf8'))
      const id = ''
      const result = applyAppIcon(
        {
          iconsDir,
          manifest,
          userData,
          exe: process.execPath,
          shortcuts: app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE,
          candidates: shortcutCandidates({
            appData: app.getPath('appData'),
            desktop: app.getPath('desktop'),
            programData: process.env.ProgramData,
          }),
          shell: {
            readShortcutLink: (file) => shell.readShortcutLink(file) as unknown as ShortcutFields,
            writeShortcutLink: (file, operation, options) => shell.writeShortcutLink(file, operation, options as Electron.ShortcutDetails),
          },
          files: {exists: existsSync, copy: (from, to) => copyFileSync(from, to)},
          setWindowIcon: (file) => window?.setIcon(nativeImage.createFromPath(file)),
        },
        id,
        changed,
      )
      return {shortcutsFailed: result.shortcutsFailed}
    } catch {
      return undefined
    }
  }
  return {
    paths: {
      userData,
      music: userFolder('music'),
      videos: userFolder('videos'),
      downloads: userFolder('downloads'),
      home: userFolder('home'),
    },
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    tools: {
      execPath: process.execPath,
      electron: true,
      resources: app.isPackaged ? path.join(process.resourcesPath, 'tools') : undefined,
    },
    resizeImage: (image) => {
      if (!boundedThumbnail(image.bytes)) return
      const decoded = nativeImage.createFromBuffer(image.bytes)
      // nativeImage cannot read WebP (YouTube's playlist thumbnails are WebP); the window shows it as it is.
      if (decoded.isEmpty()) return image.mime === 'image/webp' ? image : undefined
      const size = decoded.getSize()
      if (!size.width || !size.height || size.width * size.height > 16_000_000) return
      const factor = Math.min(1, 480 / size.width, 480 / size.height)
      const scaled = decoded.resize({
        width: Math.max(1, Math.round(size.width * factor)),
        height: Math.max(1, Math.round(size.height * factor)),
        quality: 'good',
      })
      return {mime: 'image/jpeg', bytes: scaled.toJPEG(82)}
    },
    secretBox: safeStorageBox(safeStorage),
    signInVault: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data),
    },
    signInWindow: (store) => signInWindows({BrowserWindow, session, parent: () => (window?.isDestroyed() ? undefined : window)}, store),
    pickFolder: async (defaultPath) => {
      const result = await dialog.showOpenDialog(window, {defaultPath, properties: ['openDirectory', 'createDirectory']})
      return result.canceled ? undefined : result.filePaths[0]
    },
    pickFiles: async (kind) => {
      const result = await dialog.showOpenDialog(window, {
        title: kind === 'folder' ? 'Add a folder' : 'Add files',
        properties: kind === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
        filters:
          kind === 'folder'
            ? undefined
            : [{name: 'Media', extensions: [...videoExtensions, ...audioExtensions, ...imageExtensions]}],
      })
      return result.canceled ? undefined : result.filePaths
    },
    savePlaylistFile: async (name) => {
      const result = await dialog.showSaveDialog(window, {
        title: 'Export playlist',
        defaultPath: name + '.m3u8',
        filters: [{name: 'Playlist', extensions: ['m3u8']}],
      })
      return result.canceled ? undefined : result.filePath
    },
    saveReportDialog: async (text) => {
      const result = await dialog.showSaveDialog(window, {title: 'Save setup report', defaultPath: 'Keepfin setup report.txt', filters: [{name: 'Text', extensions: ['txt']}]})
      if (result.canceled || !result.filePath) return false
      await fs.writeFile(result.filePath, text, 'utf8')
      return true
    },
    pickCookiesFile: async () => {
      const result = await dialog.showOpenDialog(window, {
        title: 'Import Netscape cookies.txt',
        properties: ['openFile'],
        filters: [{name: 'Cookie files', extensions: ['txt']}],
      })
      return result.canceled ? undefined : result.filePaths[0]
    },
    openPath: (file) => shell.openPath(file),
    showInFolder: (file) => shell.showItemInFolder(file),
    openExternal: (url) => shell.openExternal(url),
    trash: (file) => shell.trashItem(file),
    startDrag: (file, art) => {
      let dragIcon = art ? nativeImage.createFromPath(art) : nativeImage.createEmpty()
      if (dragIcon.isEmpty()) dragIcon = nativeImage.createFromPath(icon)
      window.webContents.startDrag({file, icon: dragIcon.resize({width: 64, height: 64})})
    },
    shortcuts: shell,
    notifications: {
      supported: Notification.isSupported(),
      show: (payload, fail) => {
        const alert = new Notification({
          id: payload.id,
          groupId: 'keepfin-downloads',
          title: payload.title,
          body: payload.body,
          silent: payload.silent,
          icon,
        })
        delivered.add(alert)
        alert.on('close', () => delivered.delete(alert))
        alert.on('failed', () => {
          delivered.delete(alert)
          fail('The operating system could not display this alert. Check system notification settings and Do not disturb.')
        })
        alert.on('click', () => {
          reveal({
            type: 'reveal',
            tab: payload.tab ?? (payload.job?.status === 'completed' ? 'Library' : 'Downloads'),
            group: payload.group?.id,
          })
          if (payload.job?.status === 'completed' && payload.job.file) {
            const file = payload.job.file
            void fs
              .access(file)
              .then(() => shell.showItemInFolder(file))
              .catch(() => {})
          }
        })
        alert.show()
      },
      progress: (value, indeterminate) => {
        if (window && !window.isDestroyed())
          window.setProgressBar(value, {mode: value < 0 ? 'none' : indeterminate ? 'indeterminate' : 'normal'})
      },
    },
    notify: ({title, body, silent, kind}) => {
      const alert = new Notification({groupId: `keepfin-${kind}`, title, body, silent, icon})
      delivered.add(alert)
      alert.on('close', () => delivered.delete(alert))
      alert.on('failed', () => delivered.delete(alert))
      alert.on('click', () => {
        if (kind === 'collections') reveal({type: 'reveal', tab: 'Library'})
        else showWindow()
      })
      alert.show()
    },
    focused: () => !!window && !window.isDestroyed() && window.isFocused() && !window.isMinimized(),
    updates: ({channel, hasDownloads, onReady}) => {
      const mode = updateMode({
        packaged: app.isPackaged && !testEdition,
        platform: process.platform,
        portableFile: process.env.PORTABLE_EXECUTABLE_FILE,
        setupUninstaller: () => existsSync(path.join(path.dirname(app.getPath('exe')), 'Uninstall Keepfin.exe')),
      })
      return new DesktopUpdates({
        updater: electronUpdater.autoUpdater,
        current: app.getVersion(),
        channel,
        mode,
        hasDownloads,
        openReleases: (url) => shell.openExternal(url),
        bundledNotes: () => {
          // Packaged next to the program by scripts/build/stage-release-notes.mjs; a development run reads the docs.
          const file = app.isPackaged
            ? path.join(process.resourcesPath, 'release-notes.md')
            : path.join(app.getAppPath(), 'docs', 'release-notes', `${app.getVersion()}.md`)
          try {
            return readFileSync(file, 'utf8')
          } catch {
            return undefined
          }
        },
        onReady,
        file: handFile(mode, process.platform, process.arch),
      })
    },
    firewall: windowsFirewall(),
    metered: () => windowsMetered(),
    relaunch: () => {
      app.relaunch()
      app.quit()
    },
    quit: () => app.quit(),
    windowScale: (scale, look) => {
      keepLayoutWidth(scale)
      const wanted = readLook(look)
      if (wanted) frame?.setLook(wanted)
    },
    systemAccent: () => {
      if (process.platform !== 'win32' && process.platform !== 'darwin') return undefined
      const accent = systemPreferences.getAccentColor()
      return /^[0-9a-f]{6}/i.test(accent) ? `#${accent.slice(0, 6).toLowerCase()}` : undefined
    },
    startOver: {
      pid: process.pid,
      execPath: process.execPath,
      relaunch: app.isPackaged ? (process.env.PORTABLE_EXECUTABLE_FILE ?? app.getPath('exe')) : undefined,
    },
    applyIcon,
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', showWindow)
  app
    .whenReady()
    .then(async () => {
      const started = await startHost(electronPlatform(), push)
      host = started
      session.defaultSession.protocol.handle(MEDIA_SCHEME, (request) => started.media(request))
      ipcMain.handle('keepfin:request', async (event, request: Request) => {
        if (
          !window ||
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame
        )
          throw new Error('Untrusted caller.')
        return started.handle(request, LOCAL)
      })
      const frameFile = path.join(app.getPath('userData'), 'window.json')
      const saved = readFrameFile(frameFile)
      const place = placeOn(saved.bounds, screen.getAllDisplays().map((display) => display.workArea))
      window = new BrowserWindow({
        ...place,
        ...frameOptions(process.platform, saved.look),
        show: false,
        // The renderer reports its UI scale at start (windowScale), which adjusts the minimum width.
        minWidth: MIN_LAYOUT_WIDTH,
        minHeight: MIN_WINDOW_HEIGHT,
        title: 'Keepfin',
        icon: path.join(here, '../web/icon.png'),
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(here, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      })
      frame = keepFrame(window, saved, place, frameFile, process.platform)
      if (saved.maximized) window.maximize()
      window.show()
      window.on('enter-full-screen', () => push({type: 'window', fullScreen: true}))
      window.on('leave-full-screen', () => push({type: 'window', fullScreen: false}))
      window.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
      window.webContents.on('will-navigate', (e) => e.preventDefault())
      if (process.platform === 'darwin') hideOnClose(window)
      void window.loadFile(path.join(here, '../web/index.html'))
      started.start()
      if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu((command) => reveal({type: 'menu', command}))))
      app.on('activate', showWindow)
    })
    .catch((error) => {
      dialog.showErrorBox('Keepfin could not start', String(error))
      app.quit()
    })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('before-quit', () => {
    quitting = true
  })
  // Once every window agreed to close: the downloads and the library are saved first, however often quitting is asked for.
  let closing: Promise<void> | undefined
  let closed = false
  app.on('will-quit', (event) => {
    if (closed || !host) return
    event.preventDefault()
    // after Change location the downloads and the index are already closed; the rest still flushes
    closing ??= Promise.resolve(host.close()).then(() => {}, () => {}).then(() => {
      closed = true
      app.quit()
    })
  })
}
