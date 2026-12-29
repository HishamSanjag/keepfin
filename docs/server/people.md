# People and sharing

How signing in works, who sees what, and what an owner can set for each person. Part of the [Keepfin Server guide](../server.md).

## People in your home

In **Settings › People** an owner adds everyone else with a name and a temporary password. Each person can change their password in **Settings › Account**. A person is either an **Owner** (runs the server) or a **Member**. For each member you choose two switches, both on to begin with:

| Switch | Allows |
|---|---|
| Download from links | Adding links and steering their own downloads |
| Upload files | Adding files from their device |

The People page also shows how many items and how much space each person's library takes, and lets an owner set a storage limit for each person (see [Storage limits](#storage-limits)).

People browse and play what they can see (see [Who sees what](#who-sees-what)), and save it to their own device with **Download**.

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

## Signing in

The sign-in page asks for your name and password. Your browser offers to save the password, and **Keep me signed in** keeps you signed in for 30 days (untick it on a shared computer: you are then signed out when the browser closes). The names of the people who signed in on this browser before are shown as buttons: choose one and type the password, or let your browser fill it in.

Your picture (your initials until you add a photo) is at the top right of every page. It opens your account menu: **Account**, **Switch person** (another person in your home signs in on this browser) and **Sign out**. Add or change your photo in **Settings › Account**.

Every page has its own address, like `/library` or `/settings/account`: the browser's Back and Forward buttons, reloading and bookmarks work as on any website. A video, a photo and the full music player have one too (`/watch/…`, `/photo/…`, `/playing`): Back closes them and returns to the page you were on, and after switching videos Back goes to the previous one first.

