# Keepfin Server

Keepfin Server is Keepfin running on a computer that is always on: a home server, a NAS, a Raspberry Pi or a rented server. It keeps the library and runs every download, and everyone in your home uses it from a web browser.

## What you need

- A computer that stays on and runs Linux, 64-bit Intel/AMD or ARM: a home server, a NAS, a mini PC, a Raspberry Pi 4 or 5, or a rented server.
- Room on its disk for what you download.
- Docker. On a NAS, install it from the NAS's app center. On other Linux computers, run this once, then log out and back in so you can use `docker` without `sudo`:

  ```sh
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker $USER
  ```

## Install

The image is [`hishamsanjag/keepfin`](https://hub.docker.com/r/hishamsanjag/keepfin) on Docker Hub. The same image is on GitHub as `ghcr.io/hishamsanjag/keepfin`.

1. Make a folder for Keepfin and get its [compose.yaml](server/compose.yaml):

   ```sh
   mkdir keepfin && cd keepfin
   curl -fsSLO https://raw.githubusercontent.com/HishamSanjag/keepfin/main/docs/server/compose.yaml
   ```

2. Start it:

   ```sh
   docker compose up -d
   ```

3. Check that it is running: `docker compose ps` shows `keepfin` as `healthy` after about half a minute.

Keepfin makes a `config` and a `media` folder next to `compose.yaml` and keeps everything there. You don't need to create them.

## First start

1. Get the setup code. It stops anyone else on your network from claiming the server before you do:

   ```sh
   docker compose logs
   ```

   At the end you see a block under the Keepfin name with the **Setup code**, the address to open, and the folders on this computer where your media and settings are kept. (To choose the code yourself, set `KEEPFIN_SETUP_CODE`.)

2. Find the server's address. On the server, `hostname -I` prints it: use the first number, for example `192.168.1.20`.
3. On any device at home, open `http://<that address>:8420` in a browser. On the server itself, `http://localhost:8420` works too.
4. Enter the setup code and create the **owner** account. Keep the password somewhere safe.

Two short welcome pages then open: what the server does, and the folder on the server computer where your files are kept (with a warning if they are not saved there). After them, Home shows a **Get started** list: download your first video or song, connect your phone or PC, and add the people in your home. Each one ticks itself off when it is done, and the list goes away when all are done or when you choose **Hide**. Your picture at the top right › **Setup guide** shows both again.

The owner runs the server: adding people, storage, copies, devices, the download engine and the server's settings. The details are below: [People in your home](#people-in-your-home), [Connect the Windows app](#connect-the-windows-app) and [Using it away from home](#using-it-away-from-home).

## Signing in

The sign-in page asks for your name and password. Your browser offers to save the password, and **Keep me signed in** keeps you signed in for 30 days (untick it on a shared computer: you are then signed out when the browser closes). The names of the people who signed in on this browser before are shown as buttons: choose one and type the password, or let your browser fill it in.

Your picture (your initials until you add a photo) is at the top right of every page. It opens your account menu: **Account**, **Switch person** (another person in your home signs in on this browser) and **Sign out**. Add or change your photo in **Settings › Account**.

Every page has its own address, like `/library` or `/settings/account`: the browser's Back and Forward buttons, reloading and bookmarks work as on any website. A video, a photo and the full music player have one too (`/watch/…`, `/photo/…`, `/playing`): Back closes them and returns to the page you were on, and after switching videos Back goes to the previous one first.

## Where things are kept

| Folder | What it holds |
|---|---|
| `config` (`/config` in the container) | Accounts, settings, the download history and the download engine. Back this folder up. |
| `media` (`/media` in the container) | Your Keepfin folder: everything you download and your library. |

**Using other folders.** To keep media somewhere else, for example on a second disk, change `./media` in `compose.yaml` to that folder's path, keeping `:/media` after it. Keepfin runs as the user and group set by `PUID` and `PGID` (1000, the usual first user on Linux). If your folder belongs to someone else, run `id` on the server and put their numbers there.

**Without Compose**, the same in one line:

```sh
docker run -d --name keepfin -p 8420:8420 \
  -v ./config:/config -v ./media:/media \
  --restart unless-stopped hishamsanjag/keepfin:latest
```

## Your existing music and videos

Put your existing music, videos and photos in the media folder's `Music`, `Videos` and `Photos` folders (or point `/media` at your collection) and Keepfin lists them, including files you copy in later over the network. In **Settings › Library & playback**, open a space and turn **Show other files in this folder** off if you only want what Keepfin put there.

## People in your home

In **Settings › People** an owner adds everyone else with a name and a temporary password. Each person can change their password in **Settings › Account**. A person is either an **Owner** (runs the server) or a **Member**. For each member you choose two switches, both on to begin with:

| Switch | Allows |
|---|---|
| Download from links | Adding links and steering their own downloads |
| Upload files | Adding files from their device |

The People page also shows how many items and how much space each person's library takes, and lets an owner set a storage limit for each person (see Storage limits below).

People browse and play what they can see (see Who sees what below), and save it to their own device with **Download**.

**Settings › Account › Signed-in devices** lists the browsers and the Keepfin apps you are signed in on, and signs any of them out. Changing or resetting a password signs that person out everywhere, on the apps too: they ask for the new password and then carry on where they were. Do that when a phone is lost.

## Who sees what

**Everyone has their own library.** The first time a person signs in, Keepfin makes their own Downloads, Music and Videos spaces for them, empty, in a folder of their own on the server. They can download, upload, organise, rename, tag, delete and restore everything in their own spaces, and make more spaces. What one person keeps is not shown to anyone else, not even to an owner.

**Sharing.** Only the person who owns a space decides who else gets into it. Open the space, choose Edit and pick **Who can see this space**: **Only me** (the start), **Everyone**, or **Chosen people**, each at one level:

| Level | What they can do in that space |
|---|---|
| View | See and play what is in it, and save it to their own device |
| Add | Also download, upload and import into it |
| Manage | Also rename, edit, tag, move and delete what is in it |

Nobody but the owner changes the space itself or who it is shared with. A shared space shows up beside a person's own, marked **from** the owner's name. The change applies at once for everyone who is signed in.

**Owner and Member.** An owner runs the server (people, storage, copies, devices, the engine and the server's settings). That does not open other people's libraries in Keepfin: an owner sees a member's space only when it is shared with them, and the first owner is simply the owner of the spaces that were here from the start. One thing an owner does see is the server's **Downloads** page with everyone's downloads, because an owner steers the queue.

**When you remove a person**, Keepfin asks what happens to their library. You can **delete it**, which removes their items and folders from the server for good, or **move it to you**: their spaces become yours, shared with nobody, and their files stay where they are. If they have nothing in it, they are simply removed.

One honest note: Keepfin keeps people's libraries apart inside the app, but whoever runs the server can still open the files on its disk.

## Signing in to sites

Some sites need a signed-in account (private videos, age-restricted videos, some photo posts). **Everyone has their own sign-ins.** Export a cookies file from a browser where you are signed in to the site, then choose it in **Settings › Downloads › Website sign-in**. The server keeps it for you alone: your downloads, previews and collection lists use your sign-ins, nobody else's do, and nobody else can see or copy them. The same page lists the sites you are signed in to, and lets you remove one site or all of them. Replace the file with a new export when a sign-in runs out.

An owner can turn on **Members may use the server's sign-ins** on that page (it starts off). Then a member who has no sign-in of their own for a site uses the first owner's for that site. Members never see those cookies; they only see that the server covers the site.

## Storage limits

An owner can give each person a storage limit in **Settings › People › Edit** (a size in gigabytes; empty means no limit). What counts is what is in the spaces that person owns. At or over the limit, new downloads, uploads and imports into their own spaces are refused with a message that says so, until they delete something or an owner raises the limit. A download that is already running is allowed to finish. Adding to someone else's shared space counts against the person who owns that space. Everyone sees what they hold, and their limit, in **Settings › Account**.

## Fair downloads

The server runs a set number of downloads at once. When more are waiting than there is room for, it takes turns between people, so one person with a long list does not hold up someone who adds a single link. Each person's own downloads keep the order they put them in.

## Using it away from home

Keepfin Server is meant for your home network. To reach it from outside, use [Tailscale](https://tailscale.com/): install it on the server and on your phone or laptop, then open `http://<the server's Tailscale name>:8420`. Nothing is opened to the internet.

If you already run a reverse proxy with HTTPS, point it at port 8420 and set `KEEPFIN_TRUST_PROXY` to the proxy's address so Keepfin sees the real client addresses and marks its cookies secure.

The **Paste** button reads your clipboard only when the page is opened on an `https` address or on the server itself (`http://localhost:8420`), and your browser asks you to allow it the first time. That is a browser rule for every website. On a plain `http://` address from another device, paste into the field instead: **Ctrl+V**, or press and hold the field on a phone. Tailscale's HTTPS, or a reverse proxy with HTTPS, makes the button work everywhere.

## Connect the Windows app

The Keepfin app on Windows can use your server as the main home of its library. This PC keeps the whole library (every song, video, playlist and favorite) and the files you choose under **What this PC keeps**, so it keeps working when the server is off, and catches up when the server is back.

1. In the Windows app, open **Settings › Server** and click **Connect to a server**. A window opens and looks for servers by itself, on this computer, your home network and Tailscale.
2. Click yours, or type its address under **Not listed? Type its address** (for example `http://192.168.1.10:8420`) and click **Continue**. A server that is not set up yet is listed but cannot be chosen: open it in a browser first to create the owner.
3. Type your name and your password and click **Sign in**. This PC is listed on the server as its own name; **Change** sets another.

Keepfin sends your password and sign-in only over a secure address. Plain `http://` is accepted for a home-network address (such as `192.168.1.10`, `10.x.x.x` or a name ending in `.local`), for this computer, and for a Tailscale address (a name ending in `.ts.net` or a `100.x.x.x` number). Any other `http://` address is refused: "This address needs https. Use https://, a home-network address, or a Tailscale address." The same goes for every address you add under Addresses.

A library that belongs to one person on the server is never combined into another person's: if someone else connects this PC, Keepfin says whose library it is and leaves it as it is.

If this PC's library is empty, it takes your library from the server and restarts into it. If this PC already has a library, the window goes on to a third step: **Review and combine** shows how the two combine first. Downloads, Music, Videos, Photos and Favorites become one space each; your own spaces come along beside the server's. Your files stay where they are and nothing is deleted. Click **Combine** when you are happy with it. If you close the window before that, **Settings › Server** offers the same step.

If the server signs this PC out (for example after the owner changed your password), **Settings › Server** says so; **Sign in again** opens the same window at the sign-in step for that server.

**Settings › Server** then shows the server, who you are signed in as, when it last synced and how it is going. **Sync now** catches up at once. While the server is off, a pill in the middle of the top bar says "Server off · working on this PC"; everything on this PC keeps working and goes to the server when it is back. Keepfin finds the server again by itself within half a minute of it coming back. If the server had no room for some files, they are listed as "only on this PC".

### Away from home, and several addresses

**Settings › Server › Addresses** lists every address this PC knows for the server. To reach your server away from home, install Tailscale on the server and on this PC, then click **Add address** and type the server's Tailscale address or name (for example `my-server.tail1234.ts.net:8420`). Keepfin checks that the server answers there as your server before it keeps the address. You can add as many as you like; **Remove** takes one away, but the last one always stays.

This PC asks the address that worked last first, then the others, and uses whichever answers first. When you change network (leave home, switch Wi-Fi, turn Tailscale on) it looks again by itself. **In use now** marks the one it is using.

### What this PC keeps

**Settings › Server › On this PC** decides which files come down to this PC. Your whole list, playlists, favorites and pictures always come down.

- **Keep everything**: every file comes down. This is the start-up choice while this PC has at least 50 GB of free room beyond what your library still needs.
- **Automatic**: the files you marked, plus what this PC uses most (what it downloaded itself, your favorites, then what you played in the last 30 days) up to the size you set under **Use up to**. When no size is set, it is a fifth of the free space. The bar shows how much of it is used. When the files go over the size, the ones played longest ago are removed from this PC.
- **Keep on this PC**: spaces, playlists or items you marked are never removed to make room, and come down whatever the size. **Remove** lets one go back to the automatic part. Any item's menu has the same choice, plus **Get it on this PC** (bring one file down now), **Remove from this PC** (frees space; the file is deleted here only when your server answers that it holds it, and it stays in your library) and **Where is it?**.
- **Free up space on this PC** (Settings › Storage & copies) shows first how much it frees, then removes every file another place holds, except the ones you keep. A file that is only on this PC is never removed.

A file leaves this PC only when it is in the automatic part and the server is confirmed to hold the same file. A file only this PC has is never removed. Removing a file from this PC never deletes the item from your library.

While this PC can reach the server, the downloads you start run on the server, as you: your spaces, your storage limit and your sign-ins apply, and the files come down here afterwards. While it cannot, this PC downloads them itself and sends them to the server later. Turn on **Download on this PC even when the server is reachable** if you want this PC to always do its own downloads (off by default).

To stop for a while, use **Pause using the server** (Settings › Server or the picture at the top right). If some files are only on your server it offers **Get them, then pause**. Pausing keeps your sign-in and library; **Start using the server again** carries on where it stopped. **Leave the server** forgets the sign-in and gives this PC a library of its own with the items it holds a file for. Items that are only on your server leave this PC's list (they stay on the server), and no file is moved or deleted. If an owner removes this PC from the server, Settings › Server says so and offers **Forget the server**: the library stays on this PC, nothing is deleted.

### Shared spaces on your devices

When another person shares a space with you, it shows under **Shared with you** in the Windows app's sidebar, with the owner's name and how far you can go (listen and watch, add, or manage). It is read-only here: you can play it, mark favorites, and add its songs to your own playlists. Nothing in the owner's space changes.

- **Keep on this PC** (on the space's page) copies its files to this PC, so they play without the server. Kept files count as **Keep on this PC** and are never part of your own library.
- **Without the server**, the list stays and kept songs play. Songs that are not kept are dimmed and say they need the server, and favorites and playlist changes wait for the server.
- **When an owner stops sharing** a space, it disappears from your sidebar and its kept files are removed from this PC the next time this PC reaches the server. Until then this PC cannot know, so a space can still show for a while after sharing ended.

## Connect the Android app

1. On the phone, open **Settings › Server** and tap **Connect to a server**. A full screen opens and looks for servers on your Wi-Fi network by itself.
2. Tap yours, or type its address under **Not listed? Type its address** (for example `http://192.168.1.10:8420`) and tap **Continue**. The same rule as on Windows applies: plain `http://` only for home-network and Tailscale addresses.
3. Type your name and your password and tap **Sign in**.
4. If the phone already has a library, the screen shows how the two combine before anything changes.

Under **On this phone** you choose which files the phone keeps: spaces, playlists or single items you **Keep on this phone**, plus an **Automatic** part up to the size you set, or **Keep every file on this phone**. Any item's menu has **Keep on this phone**, **Get it on this phone**, **Remove from this phone** and **Where is it?**, and **Free up space on this phone** works as on Windows. Files the phone does not keep say **On your server** and play from it while it can be reached; files only this phone has say **Only on this phone** until the server holds them too.

Your picture at the top of the screen has a dot that shows how the connection is going, and a small line under the page title says when something is not as usual ("Server off", "Server paused", "Sign in again"). Tap either for **Sync now**, **Pause using the server**, **Leave the server** and **Server settings**. The phone keeps working while the server is off and sends its changes when it is back. **Addresses** and **Download on this phone even when the server is reachable** work as on Windows.

## Backups

The server holds the files of every library, so it is the best place to back up from. As an owner, open **Settings › Storage & copies › Backups** on the server's web page and choose **Add backup**:

- **Folder on the server**: a folder on the server computer, for example a USB drive mounted at `/mnt/usb/keepfin`. It must be separate from the media and config folders. In Docker, mount it into the container first (add it under `volumes:` in compose.yaml) and enter the path as the container sees it.
- **How it follows your library**: **Backup** keeps earlier versions and what you delete; **Mirror** is an exact copy, and files removed from it wait 30 days in its trash.
- **Whose library**: one person, or **Everyone** (a separate folder per person).

Backups run every 24 hours, and **Back up now** runs one at once. **Remove** stops a backup and keeps its files. If a run would replace or remove more than a few files, it waits and shows **Apply reviewed changes** instead of doing it by itself. Every run is in the log (`backups: …`).

## Updating

```sh
docker compose pull && docker compose up -d
```

Your accounts, settings and library stay in `/config` and `/media`. Update the Windows and Android apps at about the same time.

`latest` is the newest release. To stay on one version, put its number in `compose.yaml` instead, for example `hishamsanjag/keepfin:1.2.0`.

## Forgot the owner password

On the server, run:

```sh
docker exec -it keepfin node build/server/server.js reset-password "<owner name>"
```

It prints a new password and signs that account out everywhere, on the apps too. The new password works after a few seconds; you don't need to restart anything.

## Logs

Keepfin writes one line for each thing that happens: someone signing in (or failing to), a preview, a download starting, finishing or failing, an upload, a person added or removed. To follow them as they happen, run:

```sh
docker compose logs -f
```

Each line has the time, a level (`ERROR`, `WARN`, `INFO` or `DEBUG`) and what it is about. If something is not working and you want more detail, set `KEEPFIN_LOG_LEVEL=debug` and restart the container; it then also lists every page and file request. Nothing secret is written: no passwords, setup codes, session cookies, or the parts of a link after the `?`.

## Settings in the container

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8420` | The port inside the container |
| `TZ` | `Etc/UTC` | Time zone for dates and times |
| `PUID`, `PGID` | `1000` | The user and group Keepfin runs as and that own its files (run `id` on the server to see yours) |
| `KEEPFIN_TRUST_PROXY` | (empty) | Comma-separated addresses of your reverse proxies |
| `KEEPFIN_SETUP_CODE` | (made at start) | The code the first-run page asks for; used only until the owner exists |
| `KEEPFIN_LOG_LEVEL` | `info` | How much the log says: `error`, `warn`, `info` or `debug` |
| `KEEPFIN_LOG_FORMAT` | `text` | Set to `json` for one JSON object per line, for log tools |
| `NO_COLOR` | not set | Set to `1` for a startup screen without colours (the logo in your terminal's own text colour) |
| `KEEPFIN_ALLOW_LOCAL_LINKS` | (off) | Set to `1` to let links point at addresses on your own network (they are refused by default) |

## Building the image yourself

From a copy of this repository:

```sh
docker build -f apps/server/Dockerfile -t keepfin .
```

Then use `keepfin` in place of `hishamsanjag/keepfin:latest`.
