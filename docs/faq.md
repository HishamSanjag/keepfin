# Questions and answers

## About Keepfin

**Is it really free?**
Yes. Keepfin is free and open source under the [MIT License](../LICENSE). If it's useful to you, you can [support its development](https://github.com/sponsors/HishamSanjag).

**Do I need an account?**
No. Keepfin works without any account. If you run your own [Keepfin Server](server.md), you sign in to it with the name and password made on that server; nobody else runs it.

**Is there an iPhone or Mac version?**
There is no Mac or iPhone app yet; a Mac version is being worked on. With your own [Keepfin Server](server.md) you can use Keepfin in the browser of any computer or phone.

**Are the two apps the same?**
Almost. A few things exist on one app only: crossfade is on Windows, and sharing a link straight to Keepfin is on Android.

## Privacy

**What does Keepfin connect to?**
Only the sites you download from, YouTube Music to match songs, LRCLIB for lyrics, and its own update feed. If you set up cloud copies, it also connects to your cloud account.

**Does it track me?**
No. There's no analytics or tracking.

**Is my sign-in safe?**
Your sign-in is used only for downloads and never leaves your device. If you use a Keepfin Server, downloads that run on it use only the cookies file you give it yourself, kept for you alone. Keepfin can't open anything your account can't.

**What happens if Keepfin crashes?**
It offers you the details to copy the next time it opens. They stay on your device unless you send them yourself.

## Files

**Where are my files?**
In your Keepfin folder. They're normal files you can open with any app.

**An item says "On your server". What does that mean?**
The file is on your Keepfin Server and not on this device. It plays from there. To have it here, open its menu and choose **Keep on this PC** or **Get it on this PC** (on the phone, **this phone**). See [Where your files live](files-and-sync.md).

**If I uninstall Keepfin, do I lose my files?**
No. Your folder stays where it is.

**Does clearing my download history delete files?**
No. History and files are separate, and deleting a file always asks first.

**I deleted something by mistake.**
Tap **Undo** right away, or restore it from **Settings › Storage & copies › Trash** within 30 days.

## Updates

**How do I update?**
Keepfin Setup on Windows installs updates quietly, and the Android app updates from inside the app. For the Portable EXE or the MSI, download the new version from the [downloads page](https://github.com/HishamSanjag/keepfin/releases/latest).

**How do I get new features sooner?**
Choose Beta under Updates in **Settings › About Keepfin**.

**Why does a download stop working on one site?**
Sites often change how they serve media. Keepfin's download engine checks for updates once a day, so most problems fix themselves within a day or two.

## When something goes wrong

| Problem | Try this |
|---|---|
| A video says it's private or age-restricted | [Sign in](downloading.md#private-age-restricted-or-members-only-videos), then try again |
| A download failed | Open it on Downloads and tap **Retry**. Keepfin continues where it stopped |
| Downloads got slower | If YouTube limits your connection, Keepfin runs fewer at once for a while, then goes back to your setting |
| A song didn't match | Keepfin won't save a wrong match. Try a link to the song on YouTube Music |
| The app says "Server off" | Everything on this device keeps working. Check that the server computer is on; Keepfin connects again by itself |
| The app says "Sign in again" | Your password on the server was changed. Sign in with the new one; your library and files stay as they are |
| Something else | [Open an issue](https://github.com/HishamSanjag/keepfin/issues) with your app, its version (Settings › About Keepfin) and the link |
