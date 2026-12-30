# Look after your server

Updating, backing up, moving to a new computer, and getting back in. Part of the [Keepfin Server guide](../server.md).

## Update

In the folder with `compose.yaml`:

```sh
docker compose pull && docker compose up -d
```

Your accounts, settings and library stay as they are. Update the Windows and Android apps at about the same time.

If you installed with `docker run`, get the new image, remove the old container and run the same command again. Your files are outside the container, so they stay:

```sh
docker pull hishamsanjag/keepfin:latest
docker rm -f keepfin
```

| Tag | What you get |
|---|---|
| `latest` | The newest release |
| `1.3.1` | That version, until you change it |

See [what changed](../release-notes/) before you update. The same images are at `ghcr.io/hishamsanjag/keepfin`.

## Back up

There are two things to keep: `media` holds your files, `config` holds the accounts and settings.

**Let Keepfin copy the library.** As an owner:

1. Make the folder on the backup drive yourself: `mkdir /mnt/usb/keepfin`. If Docker has to make it, Keepfin may not be allowed to write there.
2. Give the container that folder. Add a line under `volumes:`, then run `docker compose up -d`:

   ```yaml
         - /mnt/usb/keepfin:/backup
   ```

3. Open **Settings › Storage & copies › Backups** and choose **Add backup**.
4. Type `/backup`, the path as the container sees it. It must be separate from the media and config folders.
5. Choose how it follows your library:
   - **Backup** keeps earlier versions and what you delete.
   - **Mirror** is an exact copy. Files removed from it wait 30 days in its trash.
6. Choose one person, or **Everyone**.

> [!IMPORTANT]
> This copies what Keepfin downloaded and what people added with **Add files**. Files you copied into the media folder yourself are listed and play, but are not in the backup. If you have those, copy the whole `media` folder as well.

It runs every 24 hours, and **Back up now** runs it at once. If a run would replace or remove more than a few files, it waits for you to choose **Apply reviewed changes**. **Remove** stops a backup and keeps its files.

**Copy the config folder too.** Stop Keepfin first, so nothing changes while you copy:

```sh
docker compose stop
cp -a config /mnt/usb/keepfin-config
docker compose start
```

To copy your whole media folder the same way, use `cp -a media /mnt/usb/keepfin-media` in the middle line.

Keep this copy private. It holds the accounts and people's sign-ins to sites.

## Move to a new computer

1. On the old computer: `docker compose stop`.
2. Copy the whole folder to the new one: `compose.yaml`, `config` and `media`.
3. On the new one, check that `PUID` and `PGID` match the owner of the copied files, then run `docker compose up -d`.

Everyone signs in with the same name and password. If the address changed, add the new one in the apps under **Settings › Server › Addresses**.

## Forgot the owner password

On the server, run this with the owner's name:

```sh
docker exec -it keepfin node build/server/server.js reset-password "Alex"
```

It prints a new password and signs that person out everywhere. It works after a few seconds, with no restart. For anyone else, an owner can use **Settings › People › Reset password**.

## Read the log

```sh
docker compose logs -f
```

There is one line for each thing that happens: a sign-in, a download, an upload, a person added. Passwords, cookies and the private part of links are never written. For more detail, set `KEEPFIN_LOG_LEVEL=debug`.

## Remove Keepfin

`docker compose down` removes the container. The `config` and `media` folders stay until you delete them yourself.
