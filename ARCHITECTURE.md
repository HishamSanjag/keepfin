# How Keepfin is organized

One page for finding your way around: what each folder is, which code is shared, and where a change goes. For the technologies, see [tech stack](docs/tech-stack.md); for who owns which source in more detail, see [AGENTS.md](AGENTS.md).

## The idea: one app, several shells

Keepfin is **one program** with thin shells around it. A shell adds only what its place needs.

```
              ┌────────────────────────────────────────────────┐
              │  packages/ui       the screens (React)         │
              └───────────────────────┬────────────────────────┘
                                      │ requests and events (packages/shared/contracts.ts)
              ┌───────────────────────┴────────────────────────┐
              │  packages/engine   downloads, queue, library,  │
              │                    copies, devices             │
              └───────────────────────┬────────────────────────┘
                                      │ uses
              ┌───────────────────────┴────────────────────────┐
              │  core/             the rules and wording       │◄── apps/android (native phone app)
              └────────────────────────────────────────────────┘

  shells:   apps/desktop  = screens + engine in one window          → the Windows app
            apps/server   = engine on a server, screens in a browser → Keepfin Server (Docker)
            apps/android  = its own native screens and engine, sharing core/
```

| | Windows app | Keepfin Server | Android app |
|---|---|---|---|
| Screens | `packages/ui` | `packages/ui` | its own (Jetpack Compose) |
| Engine | `packages/engine` | `packages/engine` | its own (Kotlin) |
| Rules and wording | `core/` | `core/` | `core/` |
| Only its own | `apps/desktop` | `apps/server` | `apps/android` |

So a download fix or a library feature written in `packages/` reaches the Windows app and the server together. Only the phone needs its own screen, and it still takes the rules from `core/`.

## Top level

```
keepfin/
├── apps/             What people install. Each one is thin and puts the shared parts together.
│   ├── desktop/      The Windows shell: the window, tray, dialogs and app updates (Electron)
│   ├── server/       Keepfin Server: the web server, sign-in, people, uploads, video for browsers, logs
│   └── android/      The Android app: native Kotlin + Jetpack Compose
├── packages/         TypeScript shared by the Windows app and the server
│   ├── engine/       Downloads, the queue, the library, copies, devices (plain Node, no Electron)
│   ├── ui/           The React screens
│   └── shared/       Pure TypeScript both sides import: the contract, formats, rules, errors
├── core/             Shared core: Kotlin Multiplatform, compiled for the JVM (Android) and to JavaScript
├── fixtures/         Shared test cases (JSON) that both apps and the core must pass
├── content/          In-app text: the guide, "how downloads work", the What's new pages
├── assets/           Icon and brand sources, installer art
├── resources/        Files packaged with the Windows app (the app icons)
├── licenses/         Third-party license texts
├── scripts/          Build, check, test, capture and release scripts (Node)
├── docs/             The user guide, the server guide, release notes and screenshots
├── .github/workflows/  CI checks, the platform builds and the combined release
├── package.json      npm scripts for everything (build, check, test, release)
├── tsconfig.json     How the TypeScript is checked
└── compose.yaml      Runs Keepfin Server from this repository for testing (data in build/server-data)
```

## Where does my change go?

| I want to… | Put it in |
|---|---|
| change how something downloads, the queue, or the library | `packages/engine/` |
| change a screen the Windows app and the web page share | `packages/ui/` |
| add or change a request between screens and engine | `packages/shared/contracts.ts`, then the engine's `host.ts` |
| add something only Windows has (a dialog, the tray, the updater) | `apps/desktop/` |
| add something only a server has (sign-in, people, uploads, logs) | `apps/server/` |
| change a rule or wording **both** the phone and the other apps use | `core/`, with a test case in `fixtures/` |
| change a phone screen or the phone's engine | `apps/android/` |
| change text in the in-app guide | `content/guide.json` (and the matching page in `docs/`) |

## The parts

### `apps/desktop`: the Windows shell

```
apps/desktop/
├── main.ts        App lifecycle, the window, IPC (keepfin:request / keepfin:push). Hands Windows things to the engine.
├── preload.cts    Exposes only window.keepfin = {request, onPush, pathForFile}
├── updates.ts     App updates
├── appIcon.ts     The chosen app icon and its shortcuts
├── tsup.config.ts          How the main process is built
└── electron-builder.yml    Windows packaging (installer, portable, MSI)
```

These are the only files that import Electron.

### `apps/server`: Keepfin Server

```
apps/server/
├── main.ts        Starts the engine and the web server
├── http.ts        The web server: /api/v1 (requests), /media/v1 (playback), the page itself
├── accounts.ts, sessions.ts, setup-code.ts, throttle.ts   Sign-in and its protections
├── people/, primary.ts, permissions.ts   People, their own state, and what each may do
├── uploads.ts     Resumable uploads from the browser
├── stream/        Converting video a browser cannot play
├── log.ts         The container log
├── platform.ts    What a server does where Windows would show a dialog
└── Dockerfile     The container (built from the repository root; compose.yaml does that for you)
```

### `packages/engine`: what does the work

```
packages/engine/
├── host.ts        The one doorway: startHost(platform) and Host.handle(request, caller)
├── platform.ts    What a shell must provide (pick a folder, open a file, notify, secret storage)
├── engine/        The download engine: tools, inspection, downloads, galleries, music matching
├── manager.ts, manager/   The persistent download queue (parallel workers, pause/resume/retry)
├── library/       The library index, imports, playlists, play cache, media addresses
├── store/, sqlstate/   The Keepfin folder's data
├── copies/, cloud/, net/, merge/   Copies to drives, cloud accounts, paired devices, merging
└── *.test.ts      Unit tests next to the code they test
```

A shell starts the engine with `startHost(platform, push)` and passes every request to `Host.handle`. The engine never asks which system it runs on: it calls the `Platform` the shell gave it.

### `packages/ui`: the screens

```
packages/ui/
├── bridge.ts      The only way to the engine: request() and push events
├── webBridge.ts   The same over the network, when the page is served by Keepfin Server
├── shell/         App frame and navigation
├── capture/, preview/, collection/, queue/   Paste a link, choose, download, the queue
├── library/, player/   Library spaces and the players
├── setup/, start/      First start, Keepfin folder setup, intro pages
├── settings/      Settings pages, the guide, release notes
├── media/         What a page shows and its lock: sections, Customize, View
├── appearance.ts  Writes the theme from the shared core as CSS variables
├── ui/, styles/   Shared components, design tokens and one sheet per part
└── store.ts       External store with per-job subscriptions
```

Where the web page must differ from the Windows app (for example "Download to this device" instead of "Open"), a screen checks `serverMode` from `bridge.ts`.

### `packages/shared`: pure TypeScript

```
packages/shared/
├── contracts.ts   The typed contract between the screens and the engine
├── formats.ts, policy.ts, errors.ts, providers.ts, …   Pure, unit-tested logic
└── core/          Adapters, the only importers of the shared core's JavaScript build
```

### `apps/android`: the phone app (`apps/android/app/src/`)

```
src/
├── main/java/app/keepfin/
│   ├── MainActivity.kt, KeepfinApplication.kt
│   ├── EngineApi.kt, MediaEngine.kt   The typed engine surface and its implementation
│   ├── Inspector.kt, Formats.kt, ArgsPolicy.kt, DownloadRunner.kt, ProgressParser.kt   The download engine
│   ├── DownloadService.kt, DownloadNotifications.kt, PublicDownloads.kt   Foreground downloads and saving
│   ├── PlaybackService.kt, PlaybackControls.kt   Media3 background playback
│   ├── folder/, library/, devicemusic/   The Keepfin folder, the library, music already on the phone
│   ├── copies/, cloud/, net/, merge/, where/   Copies, cloud accounts, paired devices, merging, file locations
│   ├── setup/        First-start and folder setup logic
│   └── ui/           Jetpack Compose screens
├── test/             JVM unit tests
├── sharedTest/       Runs the shared fixtures/ on Android
├── androidTest/      On-device engine and Compose UI tests
└── debug/            Debug-only resources
```

### `core`: the shared core (`core/src/`)

```
core/src/
├── commonMain/kotlin/app/keepfin/core/
│   ├── choice/       What a download offers and sends (Video, Audio, Both; quality; sizes)
│   ├── formats/, args/, progress/, errors/, providers/   Engine-facing decisions
│   ├── music/, lyrics/, devicemusic/   Music matching, lyrics, music already on the device
│   ├── after/        What happens after a download (save, tags, cover art, lyrics, music video)
│   ├── library/, spaces/, dedupe/, playback/   Library rules, spaces, duplicates, playback
│   ├── copies/, sync/, merge/, cloud/, net/, sqlstate/   The Keepfin folder, copies and devices
│   └── notes/, versions/   Release notes and versions
├── commonTest/       Tests that run on both targets
├── jvmMain/, jvmTest/   JVM-only pieces
└── jsMain/, jsTest/  JavaScript-only pieces
```

The core does no I/O, so every app calls it with plain data. Rules for writing portable code are in [core/README.md](core/README.md).

## Rules that keep the parts apart

`npm run check` enforces these (`scripts/check/check-boundaries.mjs`):

- **Apps put things together; packages provide them.** A package never imports from `apps/`.
- **Only `apps/desktop` imports Electron.** The engine and the server are plain Node.
- **The screens never touch Node, files or paths.** They send structured requests through `bridge.ts`; dropped files go through `pathForFile`, and the engine re-validates every path.
- **`packages/shared` is pure:** no Electron, no Node I/O, no React.
- **Only `packages/shared/core/*.ts` imports the core's JavaScript build.**
- **The server never imports the screens' source.** It serves their built files.
- **Logic the phone also needs goes in `core/`** with a fixture in `fixtures/`, not into each app.
- Generated icon files are written by `npm run icons:build` from `assets/`; they are not edited by hand.

## Where the build output goes

| Output | Where |
|---|---|
| The screens | `build/web/` |
| The Windows app's main process | `build/desktop/` |
| Keepfin Server | `build/server/` |
| Shared core JavaScript | `build/core-js/` |
| Windows installer, portable, MSI | `releases/desktop/`, then sorted into `releases/<version>/` |
| Android APK | `releases/<version>/` (local), `releases/android/` (CI) |

None of these are committed.
