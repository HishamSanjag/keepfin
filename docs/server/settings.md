# Settings

Keepfin Server has two kinds of settings. A few belong to the **container** and are set where you installed it. Everything else is in the **Settings** pages in the browser. Part of the [Keepfin Server guide](../server.md).

## Container settings

Put them under `environment:` in `compose.yaml`, or after `-e` in `docker run`. Then run `docker compose up -d`. A plain restart doesn't read the file again.

### Basics

| Variable | Default | What it does |
|---|---|---|
| `TZ` | UTC | The time zone for dates and times, for example `Europe/Paris` |
| `PUID` | `1000` | The user Keepfin runs as, and that owns the files it makes |
| `PGID` | `1000` | The same for the group |
| `KEEPFIN_SETUP_CODE` | made at every start | Choose the setup code yourself. It is only used until the owner exists |

### Network

| Variable | Default | What it does |
|---|---|---|
| `KEEPFIN_TRUST_PROXY` | none | The address of your reverse proxy, or several with commas between them. Exact addresses only, not ranges. See [Away from home](remote-access.md#your-own-address-with-https) |
| `KEEPFIN_ALLOW_LOCAL_LINKS` | off | `1` lets people download from addresses on your own network. They are refused otherwise |
| `PORT` | `8420` | The port **inside** the container. To change the one you open, change the left number under `ports:` instead |

### Files and playing

| Variable | Default | What it does |
|---|---|---|
| `KEEPFIN_UPLOAD_LIMIT_GB` | `20` | The biggest file someone can upload from a browser |
| `KEEPFIN_TRANSCODES` | `2` | How many videos may be converted at once, until an owner chooses in **Settings** |
| `KEEPFIN_TRANSCODE_CACHE_GB` | `10` | Room for converted video, until an owner chooses in **Settings** |

### Log

| Variable | Default | What it does |
|---|---|---|
| `KEEPFIN_LOG_LEVEL` | `info` | How much is written: `error`, `warn`, `info` or `debug` |
| `KEEPFIN_LOG_FORMAT` | `text` | `json` writes one JSON object per line, for log tools |
| `NO_COLOR` | not set | `1` shows the start screen without colours |

### Folders

| In the container | What it holds | If you lose it |
|---|---|---|
| `/config` | Accounts, settings, sign-ins, download history and the download engine | You set the server up again |
| `/media` | Every file and the library that lists them | Your media is gone. [Back it up](maintenance.md#back-up) |

In `/media`, the first owner's files are in `Music`, `Videos`, `Photos` and `Downloads`. Everyone else has the same folders inside `people`. They are normal files that any other program can open.

### Extra protection

Keepfin can run with its own files locked, so nothing in the container can be changed. Add this under `keepfin:` in `compose.yaml`:

```yaml
    read_only: true
    tmpfs:
      - /tmp:exec
```

## Settings in the browser

The owner sees every page below. Members see **Appearance**, **Account**, **Help**, **Support Keepfin** and **About Keepfin**.

### Downloads

| Setting | Starts as | What it does |
|---|---|---|
| Default quality | Best quality | What is chosen when you paste a link. It can be changed for each download |
| YouTube Music links | Audio | Opens them as songs, with tags and cover |
| Default download options | Cover, tags and chapters | Also subtitles, sponsor parts and extra files beside the download |
| Organize files | By platform | A folder for each site, or everything in one folder |
| File names | Title | You can add the creator or the date |
| Add lyrics to songs | On | Looks lyrics up on LRCLIB and saves them in the song |
| Website sign-in | None | Your own cookies file, for media that needs an account. See [Signing in to sites](people.md#signing-in-to-sites) |
| Parallel downloads | 3 | How many run at once, for everyone together |
| Speed limit | None | For each download |
| Proxy | None | Sends downloads through a proxy |

### Library & playback

| Setting | Starts as | What it does |
|---|---|---|
| Keepfin mode | Keepfin Complete | **Just downloads** hides the library and the players |
| Where downloads go | By kind | Which space gets music, videos, photos and the rest |
| Spaces | Downloads, Music, Videos, Photos, Favorites | Add, edit or remove spaces. Removing one never deletes its files |
| Volume normalisation | On | Lowers loud songs so they match the quiet ones |
| Crossfade | Off | Songs overlap for a few seconds |
| Simultaneous conversions | 2 | Browsers can't play every video, so some are converted while they play. More helps several viewers and uses more processor |
| Conversion cache size | 10 GB | Keeps converted video for a while, so playing it again is quick |

### Storage & copies

| Setting | What it does |
|---|---|
| Backups | Copies of one person's library, or everyone's, to another folder on the server. See [Back up](maintenance.md#back-up) |
| Main storage | How full the disk is, and what fills it |
| Check files | Looks for files that were moved or deleted outside Keepfin |
| Trash | Deleted files wait here for 30 days |

### People

Add people, choose what each one may do, set storage limits and reset passwords. See [People and sharing](people.md).

### About Keepfin

Shows the version. **Download engine › Update automatically** is on, and checks once a day. Leave it on: when a site changes, a newer engine is the usual fix.
