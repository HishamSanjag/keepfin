# Away from home

Keepfin Server is made for your home network. There are two good ways to reach it from outside. Part of the [Keepfin Server guide](../server.md).

> [!IMPORTANT]
> Don't open port 8420 to the internet on your router. Plain `http://` sends your password unprotected.

## Tailscale (easiest)

[Tailscale](https://tailscale.com/) is a private network between your own devices. Nothing is opened to the internet.

1. Install Tailscale on the server, and on your phone or laptop.
2. Sign in to the same Tailscale account on both.
3. Open `http://<the server's Tailscale name>:8420`.

In the Keepfin apps, add that address under **Settings › Server › Addresses**. The app then uses your home address at home and this one outside, by itself. See [Several addresses](apps.md#away-from-home-and-several-addresses).

## Your own address with HTTPS

If you have a domain and run a reverse proxy, point it at port 8420 and tell Keepfin the proxy's address with `KEEPFIN_TRUST_PROXY`. Keepfin then sees people's real addresses and marks its cookies as secure. Without it, everyone seems to come from the proxy, so one person's wrong passwords can block the others for a while.

This complete `compose.yaml` runs Keepfin behind [Caddy](https://caddyserver.com/), which gets the certificate itself. Change `keepfin.example.com` to your address. Your router must send ports 80 and 443 to this computer.

```yaml
services:
  keepfin:
    image: hishamsanjag/keepfin:latest
    container_name: keepfin
    environment:
      - TZ=Etc/UTC
      - PUID=1000
      - PGID=1000
      - KEEPFIN_TRUST_PROXY=172.30.0.2
    volumes:
      - ./config:/config
      - ./media:/media
    networks:
      web:
        ipv4_address: 172.30.0.3
    restart: unless-stopped

  caddy:
    image: caddy:2
    command: caddy reverse-proxy --from keepfin.example.com --to keepfin:8420
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./caddy:/data
    networks:
      web:
        ipv4_address: 172.30.0.2
    restart: unless-stopped

networks:
  web:
    ipam:
      config:
        - subnet: 172.30.0.0/24
```

**With another proxy** (Nginx Proxy Manager, Traefik and others), make sure that it:

- passes on **WebSockets**. Keepfin uses them to show progress as it happens;
- sends `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`;
- allows big uploads. In nginx that is `client_max_body_size 0;`;
- uses an address of its own, such as `keepfin.example.com`. A folder such as `example.com/keepfin` doesn't work.

## The Paste button

The **Paste** button reads your clipboard only on an `https://` address, or on the server itself at `http://localhost:8420`. That is a browser rule for every website. On a plain `http://` address, paste into the field: **Ctrl+V**, or press and hold it on a phone.
