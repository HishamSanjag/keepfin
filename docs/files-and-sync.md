# Where your files live

Keepfin keeps your library in one place you own, and can keep it on more than one: this PC or phone, your Keepfin Server, your other devices, a drive, or a cloud account. This page explains how those places work together: what each one holds, what you see on every item, and what happens to your files when you connect, pause, leave or go offline.

## Two things: your library and your files

- **Your library** is the list: every song, video and photo, with its picture, title, playlists, favourites, play history and download history. It is the same on every device you use, and on your server.
- **Your files** are the media themselves. Each place holds the files it chooses. Your server, when you have one, holds all of them. A phone with little room may hold only some.

So a phone can show your whole library while keeping only part of the files. The rest stay a tap away: they play from your server while it can be reached, and you can bring any of them to the phone.

## The places

| Place | What it holds |
|---|---|
| **This PC / this phone** | What you choose. Without a server: everything. |
| **Your server** | Everything in your library, as long as it has room. |
| **Your other devices** | What each of them chooses. |
| **A drive, a folder or a cloud account** | What you chose when you made the copy. |

See every place, how much each holds and whether it is up to date in **Where your files are** (Settings › Devices, and on the phone also Settings › Storage & copies). Your server is listed first after this device. On a computer, Settings › Storage & copies shows your main storage and its copies under **Your library**.

## What this device keeps

In **Settings › Server** (when you use a server):

- **Keep everything**: every file comes to this device. Windows uses this by itself when the disk has plenty of room.
- **Automatic**: up to a size you choose. Keepfin keeps your own downloads, your favourites and what you played lately, and lets the oldest go when it needs room.
- **Keep on this PC / Keep on this phone**: for a space, a playlist or a single item. These always stay, whatever the size.

Letting a file go never deletes it from your library. It stays on your server and shows as **On your server**.

## What you see on each item

| You see | It means | It plays |
|---|---|---|
| Nothing extra | The file is on this device | Here |
| **On your server** | Not here; your server has it | From your server while it can be reached |
| **On** another device or copy | Not here and no server; that place has it | From a paired device that lets you play from it |
| **… · connect to play** | Same, but that place cannot be reached right now | Not until it can |
| **Coming to this PC / phone** | It is being copied here | From where it comes, until it arrives |
| **Only on this PC / phone** | Here, and no other place has it yet. Windows says so only when your server had no room for it (**· no room on the server**) | Here |
| **File missing** | The library expects it here, but the file is gone and no other place has it | No: **Remove from library** |

Every item shows its picture in every state.

## What you can do with an item

The same actions everywhere. When one cannot be used, it says why.

- **Play.**
- **Keep on this PC / phone**, or **Stop keeping**. Kept items never make room. Without a server nothing leaves by itself, so Keep is only there with one.
- **Get it on this PC / phone**: copies the file here from your server. It stays until you remove it or free up space. A file only another device has plays from that device instead.
- **Remove from this PC / phone**: frees the space. The item stays in your library and on your other places. Before the file goes, Keepfin reads it here and on the other place to make sure both are right, so you never lose the only good copy. Your server counts, and so does a copy on a drive that is connected; a cloud account or a disconnected drive does not.
- **Delete**: removes the item from your library on every device and your server. It waits in **Trash** for 30 days on each, so **Restore** brings it back.
- **Where is it?**: every place that has the file.

While a server is connected, **On this PC / On this phone** above a space's songs or files lists only what is here.

**Free up space on this PC / phone** (Settings › Storage & copies) does Remove for every file another place is confirmed to have, except the ones you keep. It tells you first how much it frees.

## Downloads

- With your server reachable, your server downloads, and the file comes to the device you started it on. It is a normal row in your downloads, with "on your server" beside it, then **Coming to this PC**, then **Saved**.
- With the server off or out of reach, the device downloads by itself, and the file goes up to your server later.
- If the server goes away in the middle, the row says **Waiting for your server**, with **Download on this PC instead**.
- **Your download history is yours**: every finished, failed or cancelled download, from any of your devices, shows on all of them, with where it ran. Removing a row from the history removes it everywhere; it never deletes the file.
- Above the Finished and Failed lists, **All devices** shows everything and **This PC** (on the phone, **This phone**) shows only what ran on that device; downloads that ran on your server or another device are left out of the list and its count.
- Other people's downloads never show in your apps. On the server's web page an owner sees everyone's, because an owner steers the queue.

## Offline

Everything keeps working on the device: play what is here, download, edit playlists, delete. Items only on your server say **On your server · connect to play**. When the server is back, everything catches up both ways by itself.

## Connecting, pausing and leaving

| You | What happens to your files |
|---|---|
| **Connect** a device with an empty library | It takes your library from the server. |
| **Connect** a device that has its own library | You review a **Combine** first: one library, the same file counted once, nothing deleted. You can separate them again within 30 days. |
| **Pause using the server** | Same library, the sync stops. Keepfin first tells you how many items are only on your server and offers **Get them, then pause**. Spaces others share with you leave this device while it is paused, and the ones you keep come back after. Resume carries on where it stopped. |
| **Leave the server** | This device keeps a library of its own with the files it holds. Items only on your server leave this device's list. Your library on the server is not touched. Connecting again later is a new Combine. |
| Removed from the server | The same as Leave. Nothing on the device is deleted. **Forget the server** clears it from the device. |
| Sign in as another person | Not on a device that holds your library: each person has their own library. |

Nothing you do here deletes a file of yours: not pausing, leaving, signing out, unpairing a device, removing a copy, or being offline for any length of time.

## Copies and backups

- A **copy** keeps your files somewhere else: Backup, Mirror or Two-way ([Your folder, copies and devices](folder-copies-devices.md)).
- A copy never brings back a file a device let go. Only **Keep** or **Get** on that device does.
- With a server, make backups **from the server**: it holds your whole library, so the backup is complete (except a file it had no room for, which says **no room on the server**). On the server's web page, **Settings › Storage & copies › Backups** backs up to a drive on the server computer ([Keepfin Server](server.md)). Each backup then shows in **Where your files are** on your devices, with when it last ran.

## Where you are

Your picture at the top of the app has a small dot that shows how the connection is going. When something is not as usual, a status pill says so: in the middle of the top bar on Windows, and under the page title on the phone. It says "Server off · working on this PC" (on the phone, "Server off"), "Syncing…" when a sync takes a while, "Server paused", "Sign in again" or "Removed from the server". When all is well, there is no pill. Tap the pill or your picture for who you are signed in as, the last sync, **Sync now**, and **Pause** or **Leave**.

When the server comes back after being off, Keepfin finds it again by itself within half a minute; you don't need to tap **Sync now**.
