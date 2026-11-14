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

The first page asks you to create the **owner** account. It also asks for a **setup code**, so that nobody else on your network can claim the server first. Keepfin prints the code in its log when it starts: run `docker logs keepfin` and look for the line that starts with "First run". (You can choose the code yourself with `KEEPFIN_SETUP_CODE`.) The owner can do everything: add people, change settings and storage, and sign in to sites. Keep the password somewhere safe.

## People in your home

In **Settings › People** the owner adds everyone else with a name and a temporary password. Each person can change their password in **Settings › Account**. For each person you choose what they may do:

| Permission | Allows |
|---|---|
| Download | Adding links and steering downloads |
| Add files | Adding files that are already on the server |
| Delete files | Deleting files and emptying the trash |
| Manage spaces | Creating and editing spaces, moving and renaming items, editing tags |

People browse and play what they can see (see Who sees what below), and save it to their own device with **Download**.

**Settings › Account › Signed-in devices** lists where you are signed in, and signs any of them out.

## Who sees what

Every person sees what they added themselves, plus the spaces you share with them. A space is private to the owners until you share it.

To change it, sign in as an owner, open a space, choose Edit and pick **Who can see this space**: **Only owners**, **Everyone**, or **Chosen people** (tick the people by name). The change applies at once for everyone who is signed in. Owners always see everything.

What a person downloads or adds stays visible to them even when it lands in a space you have not shared, and other people never see it unless you share that space.

## Signing in to sites

Some sites need a signed-in account (private videos, age-restricted videos, some photo posts). On the server the owner uses a cookies file: export one from a browser where you are signed in to the site, then choose it in **Settings › Downloads › Sign in to sites with a cookies file**.

## Using it away from home

Keepfin Server is meant for your home network. To reach it from outside, use [Tailscale](https://tailscale.com/): install it on the server and on your phone or laptop, then open `http://<the server's Tailscale name>:8420`. Nothing is opened to the internet.

If you already run a reverse proxy with HTTPS, point it at port 8420 and set `KEEPFIN_TRUST_PROXY` to the proxy's address so Keepfin sees the real client addresses and marks its cookies secure.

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
