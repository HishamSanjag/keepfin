<div align="center">

<img src="assets/branding/ink-tide/keepfin-horizontal-dark.png" width="420" alt="Keepfin">

# Keepfin

**Video and music downloader for Windows and Android, with a Mac version in beta.**

Save videos, songs and playlists from YouTube, YouTube Music, Facebook, Instagram, TikTok and more. Paste a link, choose video or audio, and download it to your device for offline use.

Or run it on **your own server** with Docker: everyone at home uses it from a browser, each with their own library.

Free and open source. No Keepfin account required.

[**Download for Windows**](https://github.com/HishamSanjag/keepfin/releases/latest) · [**Mac (beta)**](https://github.com/HishamSanjag/keepfin/releases/latest) · [**Android**](https://github.com/HishamSanjag/keepfin/releases/latest) · [**Run it on your server**](#keepfin-server) · [Website](https://keepfin.hishamsanjag.com) · [User guide](docs/README.md)

<br>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/banner-light.png">
  <img src="docs/readme/banner-dark.png" alt="Keepfin video and music downloader on Windows and Android">
</picture>

</div>

[Download](#download) · [Keepfin Server](#keepfin-server) · [Supported sites](#supported-sites) · [Features](#features) · [User guide](#user-guide) · [For developers](#for-developers)

## Download

| Your device | What to download | Other options |
| --- | --- | --- |
| **Windows** | [Keepfin Setup](https://github.com/HishamSanjag/keepfin/releases/latest), with automatic app updates | Portable EXE to run without installing; MSI for managed installs |
| **Mac** (beta) | [Keepfin Mac arm64](https://github.com/HishamSanjag/keepfin/releases/latest) for an Apple chip | **x64** for an Intel Mac. macOS asks once before the first start: [how to open it](docs/getting-started.md#on-a-mac) |
| **Android 8+** | [Keepfin APK](https://github.com/HishamSanjag/keepfin/releases/latest), with updates available inside the app | Allow APK installation when your phone asks |
| **Home server, NAS or Raspberry Pi** (optional) | [Keepfin Server](docs/server.md), with Docker | Use it from any browser, and connect the apps to it |

The links open the release page. Expand **Assets** to find the file for your device.

### Your first download

1. **Paste a link** from a supported site. On Android, you can also share a link directly to Keepfin.
2. **Choose video or audio**, then pick the quality or file format.
3. **Press Download.** Keep the file for offline use, play it in Keepfin, or open it in another app.

Choose **Just downloads** during setup for a simple downloader, or **Keepfin Complete** for the library and players too. See the [getting started guide](docs/getting-started.md) for installation and setup.

## Keepfin Server

Optional: run Keepfin on a computer that is always on, and use it from any browser at home. Everyone gets their own library, and the Windows and Android apps can use it as the home of theirs. They keep working when it is off.

All you need is [Docker](https://docs.docker.com/get-started/get-docker/). The ready-made image is [**hishamsanjag/keepfin**](https://hub.docker.com/r/hishamsanjag/keepfin) on Docker Hub, for Intel/AMD and ARM computers, including the Raspberry Pi.

**1.** Make a folder with a file named `compose.yaml` in it:

```yaml
services:
  keepfin:
    image: hishamsanjag/keepfin:latest
    container_name: keepfin
    environment:
      - TZ=Etc/UTC        # your time zone, for example Europe/Paris
      - PUID=1000         # the user that owns your files: run "id -u"
      - PGID=1000         # and its group: run "id -g"
    volumes:
      - ./config:/config  # accounts, settings and history
      - ./media:/media    # your library: music, videos and photos
    ports:
      - "8420:8420"       # the left number is the one you open in the browser
    restart: unless-stopped
```

**2.** Start it, and read your setup code:

```sh
docker compose up -d
docker logs keepfin
```

**3.** Open `http://localhost:8420`, or the server's address from another device, and create the owner account.

<details>
<summary>Or with one <code>docker run</code> command</summary>

```sh
docker run -d \
  --name keepfin \
  -e TZ=Etc/UTC \
  -e PUID=1000 \
  -e PGID=1000 \
  -p 8420:8420 \
  -v ./config:/config \
  -v ./media:/media \
  --restart unless-stopped \
  hishamsanjag/keepfin:latest
```

</details>

| Guide | |
| --- | --- |
| **[Keepfin Server guide](docs/server.md)** | Install, first start and the settings to look at first |
| [Your kind of computer](docs/server/install.md) | Raspberry Pi, Synology, Unraid, Portainer, Windows and Mac |
| [Settings](docs/server/settings.md) | Every setting, and what it does |
| [People and sharing](docs/server/people.md) · [Connect the apps](docs/server/apps.md) | For everyone at home |
| [Away from home](docs/server/remote-access.md) · [Updates and backups](docs/server/maintenance.md) · [Fixes](docs/server/troubleshooting.md) | Looking after it |

## Supported sites

YouTube · YouTube Music · Facebook · Instagram · TikTok · X · Reddit · Vimeo · Twitch · SoundCloud · Bandcamp · Pinterest · and many more.

Available media, quality and sign-in requirements depend on the site and the link. Site changes can temporarily affect downloads; see the [downloading guide](docs/downloading.md) for details.

**Spotify, Apple Music and Deezer links:** Keepfin reads the track, album or playlist details and finds matching recordings on YouTube Music. Audio comes from YouTube Music.

## Features

| What you want to do | What Keepfin offers |
| --- | --- |
| **Save a video** | Choose the available quality, up to 4K or 8K, including HDR and 60 fps when the source offers them. Save as MP4, MKV or WebM. |
| **Download only the audio** | Choose MP3, M4A, Opus, FLAC or WAV, with cover art, tags and lyrics when available. Converting to FLAC does not improve the source audio quality. |
| **Download a playlist or channel** | Review items as they load, select what you want, download several at once, and optionally check for new items later. |
| **Save photo posts** | Download images from supported posts on Instagram, Pinterest, Reddit and other sites. |
| **Choose extras** | Save subtitles, keep chapters or download part of a video. |
| **Access media that needs sign-in** | Use your own website sign-in for supported private, members-only or age-restricted content your account can access. |
| **Organize and play your files** | Use the built-in library, playlists, search and players, including lyrics and background playback. Files also open in other apps. |
| **Make it look like yours** | Twelve themes, any accent colour and four ready looks. Choose what every page shows and how every list looks. Pages stay locked until you unlock them, so nothing moves by accident. |
| **Watch without losing your place** | Switch videos from a list inside the player, step frame by frame, repeat a part, and keep a video playing in a mini player while you browse. |
| **Find something to play** | Home makes mixes from what you play, and tells you when an artist you follow releases something. |
| **Share one library at home** | Run your own [Keepfin Server](docs/server.md): everyone has their own library in the browser and shares the spaces they choose. |
| **Know where every file is** | Each item says if it is on this device or on your server. Keep it here, get it, or [free up space](docs/files-and-sync.md): a file leaves only after Keepfin has checked that another place holds a good copy. |
| **Back up or move between devices** | Make copies on another drive or a cloud account, and pair your phone and PC to play, copy or send downloads between them. |

Downloads run on your own devices, or on your own Keepfin Server if you set one up. We run no servers, and there is no account or tracking. Your media is saved as normal files in a folder you choose.

### Screenshots

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/home-light.png"><img src="docs/readme/home-dark.png" alt="Home, with the songs, videos and mixes you may want next"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/looks-light.png"><img src="docs/readme/looks-dark.png" alt="Settings, Appearance: ready looks, themes and accent colours"></picture></td>
</tr>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/customize-light.png"><img src="docs/readme/customize-dark.png" alt="Arranging Home: every section can be moved, hidden or given another shape"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/library-light.png"><img src="docs/readme/library-dark.png" alt="The music library as a table, with a song playing"></picture></td>
</tr>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/formats-light.png"><img src="docs/readme/formats-dark.png" alt="Choosing a video quality, with sizes"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/collections-light.png"><img src="docs/readme/collections-dark.png" alt="Downloads, with a playlist kept together"></picture></td>
</tr>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/player-light.png"><img src="docs/readme/player-dark.png" alt="The video player with its list open"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/mini-player-light.png"><img src="docs/readme/mini-player-dark.png" alt="A video playing on in the mini player"></picture></td>
</tr>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/places-light.png"><img src="docs/readme/places-dark.png" alt="A song that is on the server, and what can be done with it"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: light)" srcset="docs/readme/server-light.png"><img src="docs/readme/server-dark.png" alt="The people on a Keepfin Server"></picture></td>
</tr>
</table>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/android-light.png">
  <img src="docs/readme/android-dark.png" alt="Keepfin on Android" width="820">
</picture>
</p>

## User guide

| Page                                                             | What's in it                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------- |
| [Getting started](docs/getting-started.md)                       | Install, first start, your first download                   |
| [Downloading](docs/downloading.md)                               | Quality and formats, playlists, music links, private videos |
| [Library and player](docs/library-and-player.md)                 | Finding things, themes and arranging pages, the players     |
| [Your folder, copies and devices](docs/folder-copies-devices.md) | The Keepfin folder, backups, cloud copies, pairing devices  |
| [Keepfin Server](docs/server.md)                                 | Install it with Docker, people, sharing, connecting the apps |
| [Where your files live](docs/files-and-sync.md)                  | This device, your server and your copies                    |
| [Questions and answers](docs/faq.md)                             | Privacy, updates, and what to do when something goes wrong  |
| [What's new](docs/release-notes/)                                | What changed in each version                                |

## How it works

Keepfin has an app for Windows and Mac and a native Android app that share one core. Downloads run on your own device. Keepfin Server is the computer app's engine and screens in a container, used from a browser.

```mermaid
flowchart TB
    core["<b>Shared core</b> · Kotlin Multiplatform<br/>what a download offers, music matching, lyrics,<br/>spaces, copies and sync rules"]
    subgraph win["Windows and Mac app · Electron"]
        web["React window"] <-->|typed IPC| main["Main process<br/>queue, library, updates"]
        main --> wengine["Download engine"]
    end
    subgraph and["Android app · Kotlin"]
        ui["Jetpack Compose screens"] <--> engine["Engine, download service<br/>and Media3 player"]
    end
    core -->|compiled to JavaScript| main
    core -->|compiled for the JVM| engine
    win <-->|paired devices, mutual TLS| and
```

A download goes through four steps on both apps:

1. **Read:** find out what the link is (a video, a song, a playlist, a channel, a photo post).
2. **Choose:** you pick the quality or format; single videos and songs show file size estimates before downloading.
3. **Download:** several at once, with automatic retries that continue where they stopped.
4. **Save:** the file gets its title, artist, cover and details, and goes into your Keepfin folder.

Decisions both apps must make the same way are written once in `core/`, and shared test cases in `fixtures/` run on both apps to prove it.

## Tech stack

|                     | Built with                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------- |
| **Windows and Mac** | Electron, React, TypeScript, Vite, electron-builder and electron-updater                      |
| **Android**         | Kotlin, Jetpack Compose with Material 3, Media3, WorkManager, Coil                            |
| **Server**          | Node.js, the same engine and React screens as Windows, Docker                                 |
| **Shared core**     | Kotlin Multiplatform, compiled to JVM and JavaScript                                          |
| **Tests and CI**    | Node's test runner, Playwright, JUnit, Compose UI tests, GitHub Actions                       |

What each technology does here, with versions and links to its docs: **[Tech stack](docs/tech-stack.md)**.

## Project structure

```
apps/       What people install
  desktop/    Windows and Mac app shell (Electron): the window, tray, updates
  server/     Keepfin Server: the web server, sign-in, people
  android/    Android app (Kotlin, Jetpack Compose)
packages/   TypeScript the computer app and the server share
  engine/     Downloads, the queue, the library, copies, devices
  ui/         The React screens
  shared/     The typed contract and pure logic both sides use
core/       Shared core (Kotlin Multiplatform)
fixtures/   Shared test cases both apps must pass
assets/     Logo, icon and installer sources
content/    In-app guide text both apps show
scripts/    Build, check, test and release scripts
docs/       User guide, release notes and screenshots
```

The full map, and the rules that keep these parts apart: **[Project structure](ARCHITECTURE.md)**.

## For developers

Keepfin is built from one repository. These steps take you from nothing to both apps running on your machine.

### 1. Install the tools

| Tool                                                   | Version                            | Needed for                      |
| ------------------------------------------------------ | ---------------------------------- | ------------------------------- |
| [Git](https://git-scm.com/downloads)                   | any recent                         | Getting the code                |
| [Node.js](https://nodejs.org/)                         | 24 or later                        | The Windows app and all scripts |
| [JDK](https://adoptium.net/)                           | 17 or later                        | The shared core, on both apps   |
| [Android Studio](https://developer.android.com/studio) | with SDK 36 and build-tools 36.0.0 | The Android app only            |

### 2. Get the code

```powershell
git clone https://github.com/HishamSanjag/keepfin.git
cd keepfin
npm ci
```

`npm ci` installs the dependencies and turns on the pre-commit checks.

### 3. Run the Windows app

```powershell
npm start
```

This builds the shared core and the app, then opens it. The download engine fetches itself the first time you download something.

For quick interface work, `npm run dev` opens the window in a browser. It has no download engine, so nothing really downloads there.

### 4. Run the Android app

Connect a phone with USB debugging on, or start an emulator, then:

```powershell
npm run android:build -- --debug
adb install -r releases/<version>/Keepfin-Android-<version>.apk
```

The script finds the Android SDK through `ANDROID_HOME`, or its default place on Windows. You can also open the `apps/android/` folder in Android Studio and press Run.

A debug build feels noticeably slower than the real app. To judge speed, leave out `-- --debug`: that gives the optimized APK.

### 5. Build the installers

| Command                                          | What you get                                          |
| ------------------------------------------------ | ----------------------------------------------------- |
| `npm run desktop:build -- --win --publish never` | Windows Setup, Portable and MSI in `releases/desktop` |
| `npm run android:build`                          | The optimized Android APK in `releases/<version>`     |

### Useful commands

| Command                 | What it does                                                    |
| ----------------------- | --------------------------------------------------------------- |
| `npm run icons:build`   | Regenerates every app icon and the installer art from `assets/` |
| `npm run readme:images` | Rebuilds the README pictures from `docs/screenshots/`           |

`package.json` lists every other command.

### If something goes wrong

- **The Windows app won't open from a terminal:** if your shell sets `ELECTRON_RUN_AS_NODE=1`, unset it first.
- **Gradle can't find the SDK:** set `ANDROID_HOME` to your Android SDK folder.
- **A build fails on the shared core:** check that `java -version` shows 17 or later.

## Tests and checks

| Command                                      | What it proves                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `npm run check`                              | Layer rules, links, file sizes, TypeScript, unit tests and builds                                |
| `npm run gui:ui-test`                        | The Windows screens with a fake engine: flows, progress and layout                               |
| `npm run engine:test`                        | The real engine on a generated local video (`-- --live` adds YouTube, YouTube Music and Spotify) |
| `gradlew.bat :app:testDebugUnitTest`         | Android unit tests (run from `apps/android/`)                                                         |
| `gradlew.bat :app:connectedDebugAndroidTest` | Android engine and UI tests on an emulator or device                                             |

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](.github/CONTRIBUTING.md). Please report security problems privately, as described in [SECURITY.md](.github/SECURITY.md). The words used across the code are defined in [CONTEXT.md](CONTEXT.md).

## License

[MIT](LICENSE) © 2026 Hisham Sanjag. Bundled components keep their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

If Keepfin is useful to you, you can [support its development](https://github.com/sponsors/HishamSanjag).
