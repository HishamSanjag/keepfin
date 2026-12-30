# Keepfin Server

Download video, music and photos from the web into one library you own, on your own computer. Everyone at home uses it from a browser, each with their own library. The Keepfin apps for Windows and Android can connect to it.

- Paste a link and the server downloads it, even while your PC is off
- Playlists, channels, music with tags and lyrics, photo posts
- Play in the browser or the apps
- Share spaces, set storage limits, back up to another drive
- Free and open source. No account with us, no tracking

![Keepfin Server](https://raw.githubusercontent.com/HishamSanjag/keepfin/main/docs/readme/server-dark.png)

## Start

Save this as `compose.yaml` in a folder of its own:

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

```sh
docker compose up -d
docker logs keepfin
```

The log shows the address and a setup code. Open `http://localhost:8420` and create the owner account.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `-p 8420:8420` | | The web page. Change the left number for another port |
| `-v /config` | | Accounts, settings and history |
| `-v /media` | | Your library |
| `TZ` | UTC | Time zone, for example `Europe/Paris` |
| `PUID`, `PGID` | `1000` | The user and group that own your files (`id -u`, `id -g`) |
| `KEEPFIN_SETUP_CODE` | made at start | Choose the setup code yourself |
| `KEEPFIN_TRUST_PROXY` | none | The address of your reverse proxy |
| `KEEPFIN_UPLOAD_LIMIT_GB` | `20` | The biggest upload from a browser |

[All settings](https://github.com/HishamSanjag/keepfin/blob/main/docs/server/settings.md)

## Tags

| Tag | |
|---|---|
| `latest` | The newest release |
| `1.3.1` and other numbers | That version |

Both are for `linux/amd64` and `linux/arm64`. Update with `docker compose pull && docker compose up -d`.

## More

[Guide](https://github.com/HishamSanjag/keepfin/blob/main/docs/server.md) · [Synology, Unraid, Portainer, Raspberry Pi](https://github.com/HishamSanjag/keepfin/blob/main/docs/server/install.md) · [Backups and updates](https://github.com/HishamSanjag/keepfin/blob/main/docs/server/maintenance.md) · [Fixes](https://github.com/HishamSanjag/keepfin/blob/main/docs/server/troubleshooting.md) · [Website](https://keepfin.hishamsanjag.com) · [Report a problem](https://github.com/HishamSanjag/keepfin/issues)
