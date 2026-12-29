# Connect the apps

The Windows and Android apps can use your server as the main home of their library, and keep working when it is off. Part of the [Keepfin Server guide](../server.md).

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

