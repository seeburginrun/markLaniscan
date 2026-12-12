# Security

## What markLaniscan protects, and what it doesn't

Run markLaniscan on your own home network only, and don't open it to the internet.

- Until you set `ADMIN_PASSWORD`, anyone who can reach markLaniscan can see every device on your
  network and start scans.
- markLaniscan sends the password over plain HTTP, so anyone who can watch your network traffic
  can read it.
- After 10 wrong passwords in a minute, sign-in pauses for everyone, so someone on your network
  can keep you out for a while.
- The container uses host networking, so it shares the server's network and reaches every
  address the server can.
- With `VENDOR_LOOKUP_ONLINE=true`, markLaniscan sends the first half of unknown MAC addresses to
  api.macvendors.com.

Please don't report these known limits as vulnerabilities.

## Report a vulnerability

Report anything else privately through GitHub: open the repository's **Security** tab and choose
**Report a vulnerability**. Please don't open a public issue for a security problem.

Include the markLaniscan version (on `/api/health` or in `package.json`), what you did and what
happened. You'll get a reply within 14 days. markLaniscan is a hobby project, so fixes go into the
next release with no fixed timescale.
