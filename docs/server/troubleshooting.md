# When something goes wrong

Start with the log. It usually says what is wrong: `docker logs keepfin`. Part of the [Keepfin Server guide](../server.md).

## Installing and starting

| What you see | What to do |
|---|---|
| `port is already allocated` | Another program uses 8420. Change the left number under `ports:`, for example `"9000:8420"`, and open port 9000 |
| `cannot write to /media` or `/config`, and Keepfin stops | The folder belongs to another user. Run `stat -c '%u %g' <folder>` and put the two numbers after `PUID=` and `PGID=` |
| `permission denied` when you run `docker` | Log out and in again after installing Docker, or put `sudo` in front |
| `The container name "/keepfin" is already in use` | It is installed already. `docker rm -f keepfin` removes the old container and keeps your files |
| **The setup code is not right** | Every restart makes a new one. Use the last code in the log |
| The log says a folder is not one you chose | A line under `volumes:` is missing. Fix it before you download anything, or the files are lost with the container |
| A change in `compose.yaml` does nothing | Run `docker compose up -d`. `restart` doesn't read the file again |

## Opening the page

| What you see | What to do |
|---|---|
| It opens on the server but not on other devices | Use the server's address, not `localhost`. Then check the server's firewall, and that both devices are on the same network, not a guest Wi-Fi |
| You signed in wrongly a few times and now it refuses | After 5 wrong tries, wait 15 minutes. It gets longer each time |
| Progress doesn't move behind a reverse proxy | Turn on WebSockets in the proxy |
| Uploads fail behind a reverse proxy | Raise its limit for big files. See [Away from home](remote-access.md#your-own-address-with-https) |
| **Paste** does nothing | See [The Paste button](remote-access.md#the-paste-button) |

## Downloading and playing

| What you see | What to do |
|---|---|
| A site stopped working | In **Settings › About Keepfin › Download engine**, choose **Check now**, then try again |
| A site asks you to sign in | Add your sign-in in **Settings › Downloads › Website sign-in**. If you had one, export it again: they run out |
| Many downloads fail on a rented server | Some sites refuse computers in data centres. A server at home usually works |
| A video stutters or starts slowly | It is being converted. Lower **Simultaneous conversions**, or download as MP4 in Full HD, which browsers play directly |
| "Storage limit" when adding something | Delete something, or ask an owner to raise your limit |

## The apps

| What you see | What to do |
|---|---|
| The app doesn't find the server | Type its address: `http://192.168.1.20:8420`. Docker can hide it from the search |
| "This address needs https" | Plain `http://` works only at home and over Tailscale. See [Away from home](remote-access.md) |
| "Sign in again" | The password was changed. Sign in with the new one |

Still stuck? [Open an issue](https://github.com/HishamSanjag/keepfin/issues) with the version from **Settings › About Keepfin** and the lines from the log. Check the lines for names or addresses you don't want to share.
