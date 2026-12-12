# markLaniscan

> [!NOTE]
> markLaniscan is a hobby project, built with the help of AI (Claude, by Anthropic). Don't use it
> in production.

markLaniscan finds the devices on your home network and shows them as a live map and a list:
each device's IP address, MAC address, hostname and maker, and whether it's online. It pings
every address in a range you choose, reads your network's neighbour table and, if you run a
UniFi gateway, asks it for its client list too.

![The network map, with made-up devices](docs/network-map.png)

> [!CAUTION]
> markLaniscan shows everything on your network. Set a password (`ADMIN_PASSWORD`), keep it on
> your own network, and don't forward its port or put it on the internet. See [Security](#security).

## Built with

| Part | What it uses |
|---|---|
| Server | Node.js 22, [Express](https://expressjs.com/) and [Socket.IO](https://socket.io/) |
| Dashboard | [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/) and [Cytoscape.js](https://js.cytoscape.org/) for the map |
| Scanning | The system's `ping`, and `arp -a` or `ip neigh show` for MAC addresses. No root, no packet-capture drivers |
| UniFi (optional) | The UniFi OS console's local Integrations API |

## Install on Unraid

1. In the **Apps** tab, search for **markLaniscan** and click **Install**.
2. Set **Scan range** to your network, such as `192.168.1.0/24`. Ranges up to a /16 work.
3. Set **Admin password**.
4. Click **Apply**, then open `http://<server>:4000`. Sign in with any user name, such as `admin`,
   and your password.

The container uses host networking. On Docker's own network it would see only its own neighbour
table, so it would find no MAC addresses and could miss devices. To use another port, change
**Port**: with host networking, the container listens on that port directly.

To run it with Docker elsewhere:

```bash
docker run -d --name marklaniscan --network host --restart unless-stopped \
  -e SCAN_RANGE=192.168.1.0/24 -e ADMIN_PASSWORD=change-me \
  ghcr.io/seeburginrun/marklaniscan:latest
```

## Use it

![The device list, with made-up devices](docs/device-list.png)

- Click **Scan Now** to scan. Devices appear as they're found, and the bar shows progress.
- **Network Map** draws every device around your gateway: green is online, red offline.
- **Device List** shows the details. Click a column heading to sort by it.
- Type in **Search** to filter by IP address or hostname.
- Click a device for its details and its recent online history.

markLaniscan keeps devices in memory, so a restart clears the list until the next scan.

## Settings

Set these as environment variables (the Unraid template has a field for each), or in
`server/.env` when you run it from source:

| Variable | What it does | Default |
|---|---|---|
| `SCAN_RANGE` | The range to scan, as CIDR. Up to a /16 | `192.168.1.0/24` |
| `ADMIN_PASSWORD` | The password for the dashboard and API. Empty turns sign-in off | Empty |
| `PORT` | The port the dashboard listens on | `4000` |
| `PING_TIMEOUT_MS` | How long to wait for each ping | `800` |
| `PING_CONCURRENCY` | How many addresses to ping at once | `32` |
| `DNS_LOOKUP_ENABLED` | `false` skips hostname lookups, for faster scans | `true` |
| `VENDOR_LOOKUP_ONLINE` | `true` asks api.macvendors.com about makers missing from the built-in list. That sends the first half of each unknown MAC address to that service | `false` |
| `UNIFI_ENABLED` and the other `UNIFI_` variables | See [Connect a UniFi gateway](#connect-a-unifi-gateway) | Off |

## Connect a UniFi gateway

If a UniFi OS console runs your network (a UDM, UDM Pro or SE, Cloud Gateway, or CloudKey Gen2 or
later), markLaniscan can ask it for its client list. That finds devices that don't answer pings,
and adds each device's UniFi name, network and whether it's wired or wireless.

1. In UniFi OS, go to **Settings > Control Plane > Integrations** and create an API key.
2. Set `UNIFI_ENABLED=true`, `UNIFI_HOST` to the console's address (such as `192.168.1.1`) and
   `UNIFI_API_KEY` to the key. Leave `UNIFI_SITE_ID` as `default` unless you run several sites.
3. Restart markLaniscan. The **UniFi** indicator shows **Connected**.

UniFi consoles use a self-signed certificate, so markLaniscan doesn't check it unless you set
`UNIFI_VERIFY_SSL=true`. Older controllers without UniFi OS (such as a CloudKey Gen1) use another
API, which markLaniscan doesn't support.

## Run it from source

You need Node.js 20 or later.

```bash
npm install
cp server/.env.example server/.env    # then set SCAN_RANGE
npm run dev                           # the server on :4000, the dashboard on http://localhost:5173
npm test                              # the server's tests
npm run build && npm start            # the built dashboard, served by the server on :4000
```

## Security

| What | Protected by |
|---|---|
| Dashboard, API and live updates | `ADMIN_PASSWORD`, sent with HTTP Basic authentication. Without it, anyone who can reach markLaniscan sees every device on your network |
| Starting a scan | POST only, and markLaniscan refuses POSTs from other websites |
| Wrong passwords | After 10 in a minute, sign-in pauses for everyone for the rest of the minute |
| Connections | Plain HTTP, so the password crosses your network unencrypted. Put a reverse proxy with HTTPS in front if you need that |
| The container | Runs as an ordinary user. `ping` has only the raw-network capability it needs |

[SECURITY.md](SECURITY.md) explains how to report a vulnerability.

## Licence

markLaniscan is free software under the [GNU Affero General Public License 3.0](LICENSE) or any
later version. You can use, change and share it, including your changes, as long as you share
them under the same licence. That includes running a changed copy for other people over a
network: they must be able to get its source code.

## Credits

- MAC address makers come from a built-in list, and optionally from
  [api.macvendors.com](https://macvendors.com/).
- The screenshots show made-up devices.

## Release

Push a version tag (such as `v1.0.0`) and GitHub Actions builds the image
`ghcr.io/seeburginrun/marklaniscan`.
