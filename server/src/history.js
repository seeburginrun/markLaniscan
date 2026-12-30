import fs from 'fs';
import path from 'path';

const WEEK = 7 * 24 * 3600;
const DAYS = 30;
const SLOW_MS = 150;

// Each scan's result for each device, a week of it, saved to history.json.
// Points are [unix seconds, 1 online / 0 offline, reply ms or null], keyed by MAC (or IP).
// Older than that it keeps a line a day, for a month: { on, all, hours }, by local date. `hours`
// is 24 characters: '1' online all that hour, '0' offline, '~' some of each, '.' no scans.
const NO_HOURS = '.'.repeat(24);
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const mix = (a, b) => (a === '.' ? b : b === '.' || a === b ? a : '~');

class History {
  constructor() {
    this.points = {};
    this.days = {};
    this.file = null;
  }

  load(dataDir) {
    this.file = path.join(dataDir, 'history.json');
    if (!fs.existsSync(this.file)) return;
    const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (saved.version === 2) {
      this.points = saved.points;
      this.days = saved.days;
      return;
    }
    this.points = saved; // from before 1.5.0: only the week, so count its days up
    for (const [id, list] of Object.entries(saved)) for (const [t, up] of list) this.countDay(id, up, new Date(t * 1000));
  }

  save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 2, points: this.points, days: this.days }));
    fs.renameSync(tmp, this.file);
  }

  record(id, online, rtt, now = Date.now()) {
    const t = Math.round(now / 1000);
    const list = (this.points[id] ??= []);
    list.push([t, online ? 1 : 0, rtt ?? null]);
    while (list.length && list[0][0] < t - WEEK) list.shift();
    this.countDay(id, online, new Date(now));
  }

  countDay(id, online, date) {
    const day = ((this.days[id] ??= {})[dayOf(date)] ??= { on: 0, all: 0, hours: NO_HOURS });
    day.all += 1;
    if (online) day.on += 1;
    const h = date.getHours();
    day.hours = day.hours.slice(0, h) + mix(day.hours[h], online ? '1' : '0') + day.hours.slice(h + 1);
  }

  // Drops devices with nothing in the last week, and days older than a month
  prune(now = Date.now()) {
    const since = Math.round(now / 1000) - WEEK;
    for (const [id, list] of Object.entries(this.points)) if (!list.length || list.at(-1)[0] < since) delete this.points[id];
    const oldest = History.lastDays(now)[0];
    for (const [id, days] of Object.entries(this.days)) {
      for (const day of Object.keys(days)) if (day < oldest) delete days[day];
      if (!Object.keys(days).length) delete this.days[id];
    }
  }

  // The last 30 dates, oldest first
  static lastDays(now = Date.now()) {
    const d = new Date(now);
    return Array.from({ length: DAYS }, (_, i) => dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (DAYS - 1 - i), 12)));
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
    const byDay = this.days[id] ?? {};
    const days = History.lastDays(now).filter((day) => byDay[day])
      .map((day) => ({ day, uptime: Math.round((100 * byDay[day].on) / byDay[day].all), hours: byDay[day].hours }));
    const [on, all] = Object.values(byDay).reduce(([a, b], d) => [a + d.on, b + d.all], [0, 0]);
    return {
      uptime24h: History.uptime(list, t - 24 * 3600),
      uptime7d: History.uptime(list, t - WEEK),
      uptime30d: all ? Math.round((100 * on) / all) : null,
      ...History.latency(list),
      points: list,
      days,
    };
  }

  // Moves a device's history when ARP finally gives the MAC of a device known by IP
  rename(from, to) {
    if (from === to) return;
    for (const [day, old] of Object.entries(this.days[from] ?? {})) {
      const d = ((this.days[to] ??= {})[day] ??= { on: 0, all: 0, hours: NO_HOURS });
      d.on += old.on;
      d.all += old.all;
      d.hours = [...d.hours].map((h, i) => mix(h, old.hours[i])).join('');
    }
    delete this.days[from];
    if (!this.points[from]) return;
    this.points[to] = [...(this.points[to] ?? []), ...this.points[from]].sort((a, b) => a[0] - b[0]);
    delete this.points[from];
  }
}

export const history = new History();
export { History };
