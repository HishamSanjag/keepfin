# Keepfin Server

Keepfin Server is Keepfin running on a computer that is always on: a home server, a NAS, a Raspberry Pi or a rented server. It keeps the library and runs every download, and everyone in your home uses it from a web browser.

## What you need

- A computer with [Docker](https://docs.docker.com/get-docker/) that runs Linux (64-bit Intel/AMD or ARM).
- A folder for your media, with room for what you download.

## Install

1. Make a folder for Keepfin, for example `keepfin`, and save [compose.yaml](server/compose.yaml) in it.
2. Edit `compose.yaml`: replace `/path/to/your/media` with your media folder, and set `user:` to the user and group that own that folder (run `id` to see yours).
3. In that folder, run:

   ```sh
   docker compose up -d
   ```

4. Open `http://<the server's address>:8420` in a browser.

Without Compose, the same in one line:

```sh
docker run -d --name keepfin --user 1000:1000 -p 8420:8420 \
  -v /path/to/keepfin/config:/config -v /path/to/your/media:/media \
  --restart unless-stopped ghcr.io/hishamsanjag/keepfin:latest
```

| Folder in the container | What it holds |
|---|---|
| `/config` | Accounts, settings, the download history and the download engine. Back this folder up. |
| `/media` | Your Keepfin folder: everything you download and your library. |

## Your existing music and videos

Put your existing music and videos in the media folder's `Music` and `Videos` folders (or point `/media` at your collection) and Keepfin lists them, including files you copy in later over the network. In **Settings › Library & playback**, open a space and turn **Show other files in this folder** off if you only want what Keepfin put there.

## First start

The first page asks you to create the **owner** account. It also asks for a **setup code**, so that nobody else on your network can claim the server first. Keepfin prints the code in its log when it starts: run `docker logs keepfin` and look for the line that starts with "First run". (You can choose the code yourself with `KEEPFIN_SETUP_CODE`.) The owner runs the server: adding people, storage, copies, devices, the download engine and the server's settings. Keep the password somewhere safe.

## People in your home

In **Settings › People** an owner adds everyone else with a name and a temporary password. Each person can change their password in **Settings › Account**. A person is either an **Owner** (runs the server) or a **Member**. For each member you choose two switches, both on to begin with:

| Switch | Allows |
|---|---|
| Download from links | Adding links and steering their own downloads |
| Upload files | Adding files from their device |

The People page also shows how many items and how much space each person's library takes, and lets an owner set a storage limit for each person (see Storage limits below).

People browse and play what they can see (see Who sees what below), and save it to their own device with **Download**.

**Settings › Account › Signed-in devices** lists where you are signed in, and signs any of them out.

## Who sees what

**Everyone has their own library.** The first time a person signs in, Keepfin makes their own Downloads, Music and Videos spaces for them, empty, in a folder of their own on the server. They can download, upload, organise, rename, tag, delete and restore everything in their own spaces, and make more spaces. What one person keeps is not shown to anyone else, not even to an owner.

**Sharing.** Only the person who owns a space decides who else gets into it. Open the space, choose Edit and pick **Who can see this space**: **Only me** (the start), **Everyone**, or **Chosen people**, each at one level:

| Level | What they can do in that space |
|---|---|
| View | See and play what is in it, and save it to their own device |
| Add | Also download, upload and import into it |
| Manage | Also rename, edit, tag, move and delete what is in it |

Nobody but the owner changes the space itself or who it is shared with. A shared space shows up beside a person's own, marked **from** the owner's name. The change applies at once for everyone who is signed in.

**Owner and Member.** An owner runs the server (people, storage, copies, devices, the engine and the server's settings). That does not open other people's libraries in Keepfin: an owner sees a member's space only when it is shared with them, and the first owner is simply the owner of the spaces that were here from the start.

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

The Keepfin app on Windows can use your server as the main home of its library. This PC keeps a full copy of the library and every file you saved, so it keeps working when the server is off, and catches up when the server is back.

1. In the Windows app, open **Settings › Server**.
2. Type the server's address (for example `http://192.168.1.10:8420`), your name and your password. **This PC's name** is how it is listed on the server.
3. Click **Connect**.

If this PC's library is empty, it takes your library from the server and restarts into it. If this PC already has a library, Keepfin shows how the two combine first. Your files stay where they are and nothing is deleted. Click **Combine** when you are happy with it.

**Settings › Server** then shows the server, who you are signed in as, when it last synced and how it is going. **Sync now** catches up at once. While the server is off, a note in the header says "Server offline · working on this PC"; everything on this PC keeps working and goes to the server when it is back. If the server had no room for some files, they are listed as "only on this PC".

To stop, click **Stop using the server**. This PC keeps its library and every file; changes just stop going to the server. If an owner removes this PC from the server, Settings › Server says so and offers **Forget the server**: the library stays on this PC, nothing is deleted.
## Updating

```sh
docker compose pull && docker compose up -d
```

Your accounts, settings and library stay in `/config` and `/media`.

## Forgot the owner password

On the server, run:

```sh
docker exec -it keepfin node build/server/server.js reset-password "<owner name>"
```

It prints a new password and signs that account out everywhere.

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
| `KEEPFIN_TRUST_PROXY` | (empty) | Comma-separated addresses of your reverse proxies |
| `KEEPFIN_SETUP_CODE` | (made at start) | The code the first-run page asks for; used only until the owner exists |
| `KEEPFIN_LOG_LEVEL` | `info` | How much the log says: `error`, `warn`, `info` or `debug` |
| `KEEPFIN_LOG_FORMAT` | `text` | Set to `json` for one JSON object per line, for log tools |
| `KEEPFIN_ALLOW_LOCAL_LINKS` | (off) | Set to `1` to let links point at addresses on your own network (they are refused by default) |

## Building the image yourself

From a copy of this repository:

```sh
docker build -f apps/server/Dockerfile -t keepfin .
```

Then use `keepfin` in place of `ghcr.io/hishamsanjag/keepfin:latest`.
