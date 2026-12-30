# Keepfin Server

Keepfin on a computer that is always on, for everyone at home. It runs the downloads and keeps the library. People use it from any browser, and the Windows and Android apps can connect to it.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="readme/server-light.png">
  <img src="readme/server-dark.png" alt="Keepfin Server open in a browser" width="820">
</picture>

- **Paste a link in any browser** and the server downloads it, even while your PC is off.
- **Everyone has their own library**, and shares only what they choose.
- **Play in the browser or the apps.** The apps keep working when the server is off.
- **It runs on your own computer.** We run no servers and see nothing of it.

**On this page:** [What you need](#what-you-need) · [Install](#install) · [First start](#first-start) · [Settings to look at first](#settings-to-look-at-first) · [Everyday commands](#everyday-commands) · [More guides](#more-guides)

## What you need

- A computer that stays on: a home server, a NAS, a mini PC, a Raspberry Pi 4 or 5, or a rented server. It needs a 64-bit Intel, AMD or ARM processor.
- [Docker](https://docs.docker.com/get-started/get-docker/). It runs Keepfin in a box of its own, so there is nothing else to install.
- Room on the disk for what you download. Keepfin itself takes about 600 MB.

You don't need the code from this repository. Docker gets the ready-made image, [`hishamsanjag/keepfin`](https://hub.docker.com/r/hishamsanjag/keepfin), by itself.

## Install

Using a NAS, Portainer, Windows or a Mac? See [Install on your kind of computer](server/install.md).

### With Docker Compose (recommended)

1. Make a folder, for example `keepfin`, and in it a file named `compose.yaml` with this text:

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

2. In that folder, start it:

   ```sh
   docker compose up -d
   ```

### With one command

The same thing without a file:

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

### What each line means

| Line | What it does | Change it when |
|---|---|---|
| `TZ` | The time zone for dates and times ([list](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones#List)) | You want your local time |
| `PUID`, `PGID` | The user and group Keepfin runs as. Your files belong to them | `id -u` and `id -g` on your computer don't both print `1000` |
| `/config` | Accounts, settings, download history and the download engine | You want it somewhere else: change the part **before** the `:` |
| `/media` | Your whole library | Your media is on another disk: `/mnt/disk2/keepfin:/media` |
| `8420:8420` | The port | 8420 is taken: change the **left** number, for example `9000:8420` |
| `restart` | Starts Keepfin again after the computer restarts | Leave it as it is |

There are a few more, for the setup code, a reverse proxy, big uploads and logs. All of them are in [Settings](server/settings.md).

## First start

**1. Get the setup code.** It stops anyone else on your network from claiming the server before you.

```sh
docker logs keepfin
```

At the end you see this:

```text
  Keepfin Server 1.3.0
  --------------------------------------------------------------
  Open        http://localhost:8420
              http://<this computer's address>:8420
  Setup code  eqsp6vk6   enter it on the page to create the owner account
  --------------------------------------------------------------
  Media       /home/alex/keepfin/media   (/media in the container)
  Settings    /home/alex/keepfin/config   (/config in the container)
  Runs as     user 1000, group 1000   (PUID and PGID)
```

Until the owner exists, every restart makes a new code. Use the last one shown.

**2. Open Keepfin.** On the same computer, open `http://localhost:8420`. From any other device at home, use the server's address: `hostname -I` on the server prints it, and the first number is the one, for example `http://192.168.1.20:8420`.

**3. Create the owner.** Choose a name and a password, and type the setup code. The owner runs the server and adds the other people.

<img src="screenshots/server-setup.png" alt="The Set up Keepfin Server page, asking for a name, a password and the setup code" width="380">

**4. Check where your files go.** Two short pages follow. The second one shows the folder on the server where everything is kept. It should say **Saved on the server**. If it shows a warning, the `/media` line is missing from your setup.

<img src="screenshots/server-folder.png" alt="The page that shows the media folder on the server and how much room is free" width="720">

**5. Work through the Get started list.** It is on Home: download something by pasting a link in the search bar, connect your phone or PC, and add the people in your home. Each line ticks itself off.

<img src="screenshots/server-get-started.png" alt="Home on a new Keepfin Server with the Get started list" width="720">

## Settings to look at first

Keepfin works as it is. These are the ones worth a minute, in the owner's **Settings**:

| Setting | Where | Starts as | Why look at it |
|---|---|---|---|
| Default quality | Downloads | Best quality | Best can mean 4K or 8K. **Full HD · 1080p** saves a lot of room |
| Parallel downloads | Downloads › Speed and connections | 3 | How many downloads run at once, for everyone together |
| Website sign-in | Downloads | None | Needed for private or age-restricted media. Each person adds their own |
| Where downloads go | Library & playback | By kind | Which space gets music, videos and photos |
| Simultaneous conversions | Library & playback | 2 | Some videos are converted while they play. Choose 1 on a Raspberry Pi or an old NAS |
| Conversion cache size | Library & playback | 10 GB | Room for converted video. It never touches your files |
| Backups | Storage & copies | None | Copies your library to another drive every day |
| Storage limit | People › Edit | No limit | So one person can't fill the disk |

[Settings](server/settings.md) explains the rest.

## Everyday commands

Run these in the folder with `compose.yaml`:

| To | Run |
|---|---|
| Update Keepfin | `docker compose pull && docker compose up -d` |
| See if it is running | `docker compose ps` (it should say `healthy`) |
| Follow the log | `docker compose logs -f` |
| Use a changed `compose.yaml` | `docker compose up -d` |
| Stop it | `docker compose stop` |
| Start it again | `docker compose start` |

## More guides

| Guide | What you'll find |
|---|---|
| [Install on your kind of computer](server/install.md) | Linux, Raspberry Pi, Synology, Unraid, Portainer, Windows and Mac, and using a folder you already have |
| [Settings](server/settings.md) | Every setting of the container, and what the owner's settings pages do |
| [People and sharing](server/people.md) | Adding people, sharing spaces, sign-ins to sites, storage limits |
| [Connect the apps](server/apps.md) | Windows and Android, combining libraries, what each device keeps |
| [Away from home](server/remote-access.md) | Tailscale, or your own address with HTTPS |
| [Look after your server](server/maintenance.md) | Updating, backups, moving to a new computer, a forgotten password |
| [When something goes wrong](server/troubleshooting.md) | Common problems and their fixes |

Something missing or wrong? [Open an issue](https://github.com/HishamSanjag/keepfin/issues).
