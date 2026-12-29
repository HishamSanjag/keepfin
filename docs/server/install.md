# Install on your kind of computer

Every way below runs the same image, `hishamsanjag/keepfin`, with the same settings. Only the place you type them differs. When it runs, go on with [First start](../server.md#first-start).

We test Keepfin Server on Linux, on Intel/AMD and ARM. The NAS, Portainer, Windows and Mac steps follow those products' own guides. If a step no longer matches, please [tell us](https://github.com/HishamSanjag/keepfin/issues).

[Linux and Raspberry Pi](#linux-and-raspberry-pi) · [Synology](#synology) · [Unraid](#unraid) · [Portainer](#portainer) · [Windows and Mac](#windows-and-mac) · [Use a folder you already have](#use-a-folder-you-already-have)

## Linux and Raspberry Pi

1. Install Docker if you don't have it, then log out and in again:

   ```sh
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   ```

2. Follow [Install](../server.md#install).

A Raspberry Pi needs a 64-bit system: `uname -m` should print `aarch64`. Keep `/media` on a USB drive if you can, because SD cards are small and wear out.

## Synology

1. Install **Container Manager** from Package Center.
2. In File Station, make a folder for Keepfin, for example `docker/keepfin`, with two folders in it: `config` and `media`.
3. Find your user's numbers. Turn on SSH in Control Panel, connect to the NAS and run `id`. Turn SSH off again if you don't use it.
4. In Container Manager, open **Project** and choose **Create**. Give it the name `keepfin`, choose the folder from step 2 as the path, and choose to create the `docker-compose.yml` there.
5. Paste the text from [Install](../server.md#with-docker-compose-recommended), and put your numbers after `PUID=` and `PGID=`.
6. Finish the wizard. The setup code is in the container's log.

## Unraid

Keepfin is not in Community Applications yet, so add it by hand: open the **Docker** tab, choose **Add Container** and fill in:

| Field | Value |
|---|---|
| Name | `keepfin` |
| Repository | `hishamsanjag/keepfin:latest` |
| Port | container `8420`, host `8420` |
| Path | container `/config`, host `/mnt/user/appdata/keepfin` |
| Path | container `/media`, host a share of yours, for example `/mnt/user/keepfin` |
| Variable `PUID` | `99` |
| Variable `PGID` | `100` |
| Variable `TZ` | your time zone |

`99` and `100` are Unraid's own user for shared files. Paths, ports and variables are added with **Add another Path, Port, Variable, Label or Device** at the bottom.

## Portainer

1. Open **Stacks**, choose **Add stack**, name it `keepfin` and choose **Web editor**.
2. Paste the text from [Install](../server.md#with-docker-compose-recommended).
3. Change `./config` and `./media` to full paths on the server, for example `/srv/keepfin/config` and `/srv/keepfin/media`. In Portainer, `./` may not point where you expect.
4. Choose **Deploy the stack**. The setup code is in the container's **Logs**.

## Windows and Mac

This works for trying it out. For every day, a computer that is always on is better: when the PC sleeps, the server is gone.

1. Install [Docker Desktop](https://docs.docker.com/get-started/get-docker/) and start it.
2. Follow [Install](../server.md#install) in PowerShell or Terminal. Use the Compose way, because the `docker run` text is written for Linux and Mac. `PUID` and `PGID` can stay `1000`.
3. To have it start with the computer, turn on **Start Docker Desktop when you sign in** in Docker Desktop's settings.

If you only want Keepfin for yourself on one Windows PC, the [Windows app](../getting-started.md) is simpler and needs no server.

## Use a folder you already have

Keepfin can use a collection you already have. It lists the files; it doesn't copy or rename them.

1. Put your files in folders named `Music`, `Videos` and `Photos` inside one folder, for example `/mnt/media`.
2. Use that folder as `/media`:

   ```yaml
   volumes:
     - ./config:/config
     - /mnt/media:/media
   ```

3. Find out who owns it. `stat -c '%u %g' /mnt/media` prints two numbers. Put the first after `PUID=` and the second after `PGID=`.
4. Run `docker compose up -d`.

> [!IMPORTANT]
> Keepfin lists and plays files you put in the folder yourself, but its **Backups** copy only what Keepfin downloaded or what you added with **Add files**. Back up your own collection yourself, for example by copying the whole media folder.

Keepfin adds its own `Downloads`, `people` and hidden `.keepfin` folders beside yours. Files you copy in later show up too. If you only want to see what Keepfin put there, open the space's **Edit** in **Settings › Library & playback** and turn **Show other files in this folder** off.
