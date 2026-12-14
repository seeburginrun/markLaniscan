import fs from 'fs';
import path from 'path';

const WEEK = 7 * 24 * 3600;
const SLOW_MS = 150;

// Each scan's result for each device, a week of it, saved to history.json.
// Points are [unix seconds, 1 online / 0 offline, reply ms or null], keyed by MAC (or IP).
class History {
  constructor() {
    this.points = {};
    this.file = null;
  }

  load(dataDir) {
    this.file = path.join(dataDir, 'history.json');
    if (fs.existsSync(this.file)) this.points = JSON.parse(fs.readFileSync(this.file, 'utf8'));
  }

  save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.points));
    fs.renameSync(tmp, this.file);
  }

  record(id, online, rtt, now = Date.now()) {
    const t = Math.round(now / 1000);
    const list = (this.points[id] ??= []);
    list.push([t, online ? 1 : 0, rtt ?? null]);
    while (list.length && list[0][0] < t - WEEK) list.shift();
  }

  // Drops devices with nothing in the last week
  prune(now = Date.now()) {
    const since = Math.round(now / 1000) - WEEK;
    for (const [id, list] of Object.entries(this.points)) if (!list.length || list.at(-1)[0] < since) delete this.points[id];
  }

  // Share of scans online since a time, as a whole percentage, or null with no scans
  static uptime(list, since) {
    const recent = list.filter((p) => p[0] >= since);
    return recent.length ? Math.round((100 * recent.filter((p) => p[1]).length) / recent.length) : null;
  }

  // The middle reply time of the last few answers, and whether it's slow
  static latency(list) {
    const times = list.filter((p) => p[1] && p[2] !== null).slice(-6).map((p) => p[2]).sort((a, b) => a - b);
    if (!times.length) return { rtt: null, slow: false };
    const rtt = times[Math.floor(times.length / 2)];
    return { rtt, slow: rtt > SLOW_MS };
  }

  summary(id, now = Date.now()) {
    const list = this.points[id] ?? [];
    const t = Math.round(now / 1000);
    return {
      uptime24h: History.uptime(list, t - 24 * 3600),
      uptime7d: History.uptime(list, t - WEEK),
      ...History.latency(list),
      points: list,
    };
  }

  // Moves a device's history when ARP finally gives the MAC of a device known by IP
  rename(from, to) {
    if (from === to || !this.points[from]) return;
    this.points[to] = [...(this.points[to] ?? []), ...this.points[from]].sort((a, b) => a[0] - b[0]);
    delete this.points[from];
  }
}

export const history = new History();
export { History };
