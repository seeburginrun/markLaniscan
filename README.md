# markLaniscan

> [!NOTE]
> markLaniscan is a hobby project, built with the help of AI (Claude, by Anthropic). Don't use it
> in production.

markLaniscan finds the devices on your home network and shows them as a live map and a list:
each device's name, type, room, IP address, MAC address and maker, whether it's online, and a month
of its history. It pings every address in a range you choose, reads your network's neighbour table,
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
2. Set **Scan range** to your network, such as `192.168.1.0/24`. Ranges up to a /16 work, and you can
   list several with commas between them.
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
  ring is online, red offline, and a dashed ring means you haven't approved the device. Tick
  **Group by room** to draw a box around each room's devices.
- **Device List** shows the details, including each device's reply time. Slow replies (over 150 ms)
  show in amber. Click a column heading to sort by it.
- Filter by **type**, by **room**, by **approval**, or type in **Search** (IP or MAC address, name, maker,
  model, room or notes).
- **Export CSV** downloads the device list for a spreadsheet.
- Click a device for its details: what it announces itself as, its model, what it's connected
  through, and its history: time online over 24 hours, 7 days and 30 days, an hour-by-hour strip,
  its reply times, and **Day by day**, with a row for each day of the last month. There you can:
  - give it a **Name**, **Room** and **Notes**, and change its **Type** if the guess is wrong. These
    follow the device's MAC address if its IP address changes
  - tick **Approved** once you know what it is. Not approved devices are marked in the list and
    the map, and **Not approved** in the bar shows only them. **Approve all** approves everything
    you have now, so only newcomers stand out
  - tick **Alert me when it goes offline or comes back**. It counts as offline after missing 2
    scans in a row, so one dropped ping doesn't set off an alert
  - tick **Show it in Home Assistant**, once you've [set up MQTT](#home-assistant-sensors)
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

markLaniscan saves its devices to `devices.json`, and each device's scans to `history.json` (a
week of every scan, and a month of days), in its data folder (`/data` in the container) after each scan, so both survive a
restart or an update.

## Alerts

Set an alert URL (`ALERT_WEBHOOK_URL`, or on the **Settings** page), and markLaniscan posts a
message there:

| `event` | When |
|---|---|
| `new_device` | A device it has never seen joins your network: a new MAC address, or a new IP address for a device without one. The first scan learns what's already there and sends nothing |
| `device_offline` | A device you watch misses 2 scans in a row |
| `device_online` | A device you watch answers again after that |
| `new_port` | A device answers on a port it never had open before. Its first port check is the starting point and sends nothing. The checks run weekly, so this can take a week |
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
| ntfy | `https://ntfy.sh/<topic>`, or your own server's. Set `ALERT_FORMAT` to `ntfy`. Anyone who knows a topic on ntfy.sh can read it, so pick a name nobody can guess |
| Discord | The channel's webhook address, from **Edit channel > Integrations**. Set `ALERT_FORMAT` to `discord` |

`ALERT_FORMAT` is also **Format** on the **Settings** page. Alerts to ntfy.sh and Discord leave your
network, with your devices' names and addresses in them.

### Quiet hours

Set `ALERT_QUIET_HOURS` (or **Quiet hours** on the **Settings** page) to two times, such as
`22:00-07:00`. Alerts that come up between them wait, and when the quiet hours end you get them as
one message with the `event` `quiet_hours`: `message` lists the first 20 and `alerts` holds them
all. If only one waited, it arrives in its usual form, with `at` for when it happened. Waiting
alerts survive a restart.

The times follow the container's `TZ`, which Unraid sets for you. Without it, they're UTC. Every alert waits, including the
conflict ones.

## Home Assistant sensors

markLaniscan can give Home Assistant a sensor for each device you choose, which shows whether the
device is online. You need an MQTT broker, such as Home Assistant's Mosquitto add-on, and its MQTT
integration.

1. On the **Settings** page, set **MQTT address** to the broker, such as `mqtt://192.168.1.10:1883`,
   and its user name and password. Click **Save**. The page says whether the broker answered.
2. Open a device and tick **Show it in Home Assistant**.

The sensor appears in Home Assistant by itself, in the device's room if you set one. It has the IP
address, MAC address, reply time and last seen time as attributes, and updates after each scan. A
device counts as offline after missing 2 scans in a row. If markLaniscan stops, its sensors go to
**Unavailable**. Untick the box to remove a sensor.

`mqtt://` sends the password unencrypted. Use `mqtts://` if your broker has a trusted certificate.

## Back up your names and notes

On the **Settings** page, **Download a backup** saves one file with the names, rooms, notes, types,
approvals and tick boxes you've set. **Restore a backup** puts them back. It replaces what you've set
on the devices in the file, and leaves the others alone.

The file leaves out the settings on that page and the history. To keep those too, back up the whole
data folder.

## Settings

The **Settings** page changes the scan range, how often and how it scans, the alert URL,
format and quiet hours, MQTT and the UniFi connection while markLaniscan runs. It saves them to `settings.json` in the data folder, and
they win over the template's values until you click **Reset to template values**. The API key,
the MQTT password and the alert URL are never shown again once saved. The password and port can only be set in the
template.

Set these as environment variables (the Unraid template has a field for each), or in
`server/.env` when you run it from source:

| Variable | What it does | Default |
|---|---|---|
| `SCAN_RANGE` | The range to scan, as CIDR. Separate several with commas. Up to a /16 in all. See [Networks with VLANs](#networks-with-vlans) | `192.168.1.0/24` |
| `ADMIN_PASSWORD` | The password for the dashboard and API. Empty turns sign-in off, and the dashboard shows a warning | Empty |
| `PORT` | The port the dashboard listens on | `4000` |
| `PING_TIMEOUT_MS` | How long to wait for each ping | `800` |
| `PING_CONCURRENCY` | How many addresses to ping at once | `32` |
| `SCAN_INTERVAL_MINUTES` | Minutes between automatic scans, up to 10080 (a week). `0` turns them off | `15` |
| `ALERT_WEBHOOK_URL` | Where to post alerts. See [Alerts](#alerts) | Empty |
| `ALERT_QUIET_HOURS` | When alerts wait, such as `22:00-07:00`. See [Quiet hours](#quiet-hours) | Empty |
| `ALERT_FORMAT` | How alerts are written: `json`, `ntfy` or `discord` | `json` |
| `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD` | The broker for [Home Assistant sensors](#home-assistant-sensors) | Empty |
| `DATA_DIR` | Where `devices.json` is kept. Empty keeps devices in memory only | `/data` in the container |
| `PUID`, `PGID` | Who owns the data folder | `99`, `100` (Unraid's nobody and users) |
| `DNS_LOOKUP_ENABLED` | `false` skips hostname lookups, for faster scans | `true` |
| `AUTO_PORT_CHECK` | `false` stops the port checks after each scan | `true` |
| `VENDOR_LOOKUP_ONLINE` | `true` asks api.macvendors.com about makers missing from the built-in list. That sends the first half of each unknown MAC address to that service | `false` |
| `UNIFI_ENABLED` and the other `UNIFI_` variables | See [Connect a UniFi gateway](#connect-a-unifi-gateway) | Off |

### Networks with VLANs

List each VLAN's range, such as `192.168.1.0/24, 192.168.20.0/24`. markLaniscan learns a range you
add without sending a new-device alert for everything in it.

Your router has to let markLaniscan reach the other VLANs, and their devices have to answer pings.
MAC addresses, makers and most names don't cross a router, so on another VLAN markLaniscan knows a
device by its IP address alone. With a UniFi gateway connected, it gets the MAC addresses and names
from UniFi.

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
| MQTT | Sent only to the broker you set, for the devices you tick |
| Name lookups | mDNS, SSDP and NetBIOS questions on your own network only. A device's UPnP description is read only from that device's own address |
| Port checks | A connection attempt to 19 ports, and the title of any web page, following redirects only on the same device. Intrusion detection (such as UniFi's) can see this as a port scan: allow markLaniscan's address there, or turn automatic checks off |
| Settings page | Behind the password like the rest. Once saved, the UniFi API key, MQTT password and alert URL never go back to the browser. `settings.json` is readable only by the container's user |

[SECURITY.md](SECURITY.md) explains how to report a vulnerability.

## Roadmap

Version 1.6.0 added a warning for when no password is set. Nothing else is waiting. To suggest something, open an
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
`ghcr.io/seeburginrun/marklaniscan`. Then change the version under `<Branch>` in
`deploy/marklaniscan.xml`, and copy that file to
[unraid-templates](https://github.com/seeburginrun/unraid-templates).
