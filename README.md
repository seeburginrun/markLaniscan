# markLaniscan

> [!NOTE]
> markLaniscan is a hobby project, built with the help of AI (Claude, by Anthropic). Don't use it
> in production.

markLaniscan finds the devices on your home network and shows them as a live map and a list:
each device's name, type, IP address, MAC address and maker, whether it's online, and a week of
its history. It pings every address in a range you choose, reads your network's neighbour table,
listens for the names devices announce (Bonjour, UPnP and Windows names) and, if you run a UniFi
gateway, asks it for its clients and how they're connected.

![The network map, with made-up devices](docs/network-map.png)

> [!CAUTION]
> markLaniscan shows everything on your network. Set a password (`ADMIN_PASSWORD`), keep it on
> your own network, and don't forward its port or put it on the internet. See [Security](#security).

## Built with

| Part | What it uses |
|---|---|
| Server | Node.js 24, [Express](https://expressjs.com/) and [Socket.IO](https://socket.io/) |
| Dashboard | [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/) and [Cytoscape.js](https://js.cytoscape.org/) for the map |
| Scanning | The system's `ping`, and `arp -a` or `ip neigh show` for MAC addresses. mDNS, SSDP and NetBIOS queries for names, written for markLaniscan. No root, no packet-capture drivers |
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

- markLaniscan scans a few seconds after it starts, then every 15 minutes. Click **Scan Now** to
  scan straight away. Devices appear as they're found, and the bar shows progress.
- **Network Map** draws each device with an icon for its type. With UniFi, it follows your real
  layout: the router, then its switches and access points, then each device under the one it's
  connected through (a dashed line is Wi-Fi). Without UniFi, devices sit around one hub. A green
  ring is online, red offline, and a dashed ring means you haven't approved the device.
- **Device List** shows the details, including each device's reply time. Slow replies (over 150 ms)
  show in amber. Click a column heading to sort by it.
- Filter by **type**, by **approval**, or type in **Search** (IP or MAC address, name, maker,
  model or notes).
- **Export CSV** downloads the device list for a spreadsheet.
- Click a device for its details: what it announces itself as, its model, what it's connected
  through, and a week of history (time online over 24 hours and 7 days, an hour-by-hour strip
  and its reply times). There you can:
  - give it a **Name** and **Notes**, and change its **Type** if the guess is wrong. These follow
    the device's MAC address if its IP address changes
  - tick **Approved** once you know what it is. Not approved devices are marked in the list and
    the map, and **Not approved** in the bar shows only them. **Approve all** approves everything
    you have now, so only newcomers stand out
  - tick **Alert me when it goes offline or comes back**. It counts as offline after missing 2
    scans in a row, so one dropped ping doesn't set off an alert
  - click **Wake** to send it a Wake-on-LAN packet, if it has a MAC address and Wake-on-LAN is on
  - click **Check ports** to see which common services it answers on, such as SSH, a web page,
    file sharing, a printer or Home Assistant. That's a plain connection attempt to 19 ports.
    Web pages it finds are listed by their title, as links
- After each scan, markLaniscan checks up to 8 devices for open ports by itself, until every
  device has had a check that week. The ports help it guess what a device is. Turn this off on
  the **Settings** page or with `AUTO_PORT_CHECK=false`.

> [!WARNING]
> A port check is a small port scan: markLaniscan tries to connect to 19 ports on the device.
> Firewalls and intrusion detection, such as UniFi's Threat Management or CrowdSec, can flag it
> and block markLaniscan's address. Allow that address there before you check ports, or turn
> automatic port checks off. Only check devices on a network you own or may test.
- If the last scan found a network conflict, a warning above the list explains it. See
  [Alerts](#alerts).

![A device's details: its links, connection and a week of history, with made-up data](docs/device-details.png)

How it names a device, first match first: the name you gave it, its UniFi name, the name it
announces (Bonjour/mDNS, UPnP), its DNS hostname, then its Windows (NetBIOS) name. It guesses the
type from the services it announces, its open ports, maker, model and name.

markLaniscan saves its devices to `devices.json`, and a week of each device's scans to
`history.json`, in its data folder (`/data` in the container) after each scan, so both survive a
restart or an update.

## Alerts

Set an alert URL (`ALERT_WEBHOOK_URL`, or on the **Settings** page), and markLaniscan posts a
message there:

| `event` | When |
|---|---|
| `new_device` | A device it has never seen joins your network: a new MAC address, or a new IP address for a device without one. The first scan learns what's already there and sends nothing |
| `device_offline` | A device you watch misses 2 scans in a row |
| `device_online` | A device you watch answers again after that |
| `ip_conflict` | UniFi and markLaniscan's neighbour table give one IP address two different MAC addresses. Often a device with a fixed address clashing with one from DHCP |
| `duplicate_mac` | One MAC address answers for several IP addresses in your range. That's how ARP spoofing looks, so check it |
| `mac_changed` | An approved device's IP address now answers with a MAC address you haven't approved |

A conflict alert goes out once, when the conflict starts. It shows on the dashboard until a scan
no longer finds it.

Each alert is a JSON POST:

```json
{ "event": "new_device", "title": "New device on your network",
  "message": "kitchen-pi joined at 192.168.1.42 (AA:BB:CC:00:00:42).",
  "device": { "ip": "192.168.1.42", "mac": "AA:BB:CC:00:00:42", "hostname": "kitchen-pi", "vendor": "Raspberry Pi" } }
```

| Service | `ALERT_WEBHOOK_URL` |
|---|---|
| Home Assistant | `http://<home-assistant>:8123/api/webhook/<webhook-id>`, from an automation with a **Webhook** trigger. Use `trigger.json.message` in its notify action |
| Gotify | `http://<gotify>/message?token=<app-token>` |

### Quiet hours

Set `ALERT_QUIET_HOURS` (or **Quiet hours** on the **Settings** page) to two times, such as
`22:00-07:00`. Alerts that come up between them wait, and when the quiet hours end you get them as
one message with the `event` `quiet_hours`: `message` lists the first 20 and `alerts` holds them
all. If only one waited, it arrives in its usual form, with `at` for when it happened. Waiting
alerts survive a restart.

The times follow the container's `TZ`, which Unraid sets for you. Without it, they're UTC. Every alert waits, including the
conflict ones.

## Settings

The **Settings** page changes the scan range, how often and how it scans, the alert URL, quiet
hours and the UniFi connection while markLaniscan runs. It saves them to `settings.json` in the data folder, and
they win over the template's values until you click **Reset to template values**. The API key and
the alert URL are never shown again once saved. The password and port can only be set in the
template.

Set these as environment variables (the Unraid template has a field for each), or in
`server/.env` when you run it from source:

| Variable | What it does | Default |
|---|---|---|
| `SCAN_RANGE` | The range to scan, as CIDR. Up to a /16 | `192.168.1.0/24` |
| `ADMIN_PASSWORD` | The password for the dashboard and API. Empty turns sign-in off | Empty |
| `PORT` | The port the dashboard listens on | `4000` |
| `PING_TIMEOUT_MS` | How long to wait for each ping | `800` |
| `PING_CONCURRENCY` | How many addresses to ping at once | `32` |
| `SCAN_INTERVAL_MINUTES` | Minutes between automatic scans, up to 10080 (a week). `0` turns them off | `15` |
| `ALERT_WEBHOOK_URL` | Where to post alerts. See [Alerts](#alerts) | Empty |
| `ALERT_QUIET_HOURS` | When alerts wait, such as `22:00-07:00`. See [Quiet hours](#quiet-hours) | Empty |
| `DATA_DIR` | Where `devices.json` is kept. Empty keeps devices in memory only | `/data` in the container |
| `PUID`, `PGID` | Who owns the data folder | `99`, `100` (Unraid's nobody and users) |
| `DNS_LOOKUP_ENABLED` | `false` skips hostname lookups, for faster scans | `true` |
| `AUTO_PORT_CHECK` | `false` stops the port checks after each scan | `true` |
| `VENDOR_LOOKUP_ONLINE` | `true` asks api.macvendors.com about makers missing from the built-in list. That sends the first half of each unknown MAC address to that service | `false` |
| `UNIFI_ENABLED` and the other `UNIFI_` variables | See [Connect a UniFi gateway](#connect-a-unifi-gateway) | Off |

## Connect a UniFi gateway

If a UniFi OS console runs your network (a UDM, UDM Pro or SE, Cloud Gateway, or CloudKey Gen2 or
later), markLaniscan can ask it for its client list and its own switches and access points. That
finds devices that don't answer pings, adds each device's UniFi name, network and whether it's
wired or wireless, and draws the map as your network is really laid out. UniFi's API doesn't give
Wi-Fi signal strength, so markLaniscan doesn't show it.

1. In UniFi OS, go to **Settings > Control Plane > Integrations** and create an API key.
2. Set `UNIFI_ENABLED=true`, `UNIFI_HOST` to the console's address (such as `192.168.1.1`) and
   `UNIFI_API_KEY` to the key. Leave `UNIFI_SITE_ID` as `default` unless you run several sites.
3. Restart markLaniscan. The **UniFi** indicator shows **Connected**.

UniFi consoles use a self-signed certificate, so markLaniscan doesn't check it unless you set
`UNIFI_VERIFY_SSL=true`. Older controllers without UniFi OS (such as a CloudKey Gen1) use another
API, which markLaniscan doesn't support.

## Run it from source

You need Node.js 22 or later.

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
| The container | Starts as root only to hand the data folder to `PUID`:`PGID`, then runs as that user. `ping` has only the raw-network capability it needs |
| Alerts | Sent only to the alert URL you set. They hold the device's details |
| Name lookups | mDNS, SSDP and NetBIOS questions on your own network only. A device's UPnP description is read only from that device's own address |
| Port checks | A connection attempt to 19 ports, and the title of any web page, following redirects only on the same device. Intrusion detection (such as UniFi's) can see this as a port scan: allow markLaniscan's address there, or turn automatic checks off |
| Settings page | Behind the password like the rest. Once saved, the UniFi API key and alert URL never go back to the browser. `settings.json` is readable only by the container's user |

[SECURITY.md](SECURITY.md) explains how to report a vulnerability.

## Roadmap

Next:

- [ ] **An alert when a device opens a new port.** The weekly port checks already collect the ports,
  so markLaniscan can tell you when a camera or a plug starts answering on one it didn't use before.
- [ ] **Back up and restore** your names, notes, types and approvals as one file, from the
  **Settings** page.
- [ ] **Rooms.** Say where each device is, then filter the list and group the map by room.

Later:

- [ ] Home Assistant sensors over MQTT, one for each device you choose, to show whether it's online
- [ ] Alerts in the formats ntfy and Discord expect
- [ ] More than one scan range, for networks split into VLANs
- [ ] A month of history, with a day-by-day view

Nothing here has a date. To suggest something, open an
[issue](https://github.com/seeburginrun/markLaniscan/issues).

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
