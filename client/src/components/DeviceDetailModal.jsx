import { useEffect, useState } from 'react';
import { apiClient } from '../api/client.js';
import { TYPES, TypeIcon } from '../deviceTypes.jsx';

const STATUS_COLORS = { online: 'text-online', offline: 'text-offline', unknown: 'text-slate-400' };
const BUTTON = 'rounded border border-slate-600 hover:bg-slate-800 disabled:opacity-60 px-3 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';
const FIELD = 'w-full rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';
const CHECK = 'accent-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
const ms = (rtt) => (rtt === null || rtt === undefined ? '—' : `${rtt < 1 ? '<1' : Math.round(rtt)} ms`);

// What you set on the device, saved on the server: name, room, notes, type, watch and approval.
function LabelForm({ device, rooms, mqtt }) {
  const [form, setForm] = useState({
    name: device.name || '',
    notes: device.notes || '',
    room: device.room || '',
    type: device.type !== device.guessedType ? device.type : '',
    watch: Boolean(device.watch),
    approved: Boolean(device.approved),
    homeAssistant: Boolean(device.homeAssistant),
  });
  const [state, setState] = useState({ busy: false, text: '', error: false });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  async function save(event) {
    event.preventDefault();
    setState({ busy: true, text: 'Saving…', error: false });
    try {
      await apiClient.put(`/devices/${encodeURIComponent(device.ip)}/label`, form);
      setState({ busy: false, text: 'Saved.', error: false });
    } catch (error) {
      setState({ busy: false, text: error.response?.data?.message || 'Not saved.', error: true });
    }
  }

  return (
    <form onSubmit={save} className="space-y-2 mb-4">
      <label className="block text-sm">
        <span className="text-slate-500">Name</span>
        <input className={FIELD} value={form.name} maxLength={60} placeholder={device.displayName || 'Such as Kitchen Pi'} onChange={set('name')} />
      </label>
      <label className="block text-sm">
        <span className="text-slate-500">Type</span>
        <select className={FIELD} value={form.type} onChange={set('type')}>
          <option value="">{`Guessed: ${TYPES[device.guessedType] || TYPES.other}`}</option>
          {Object.entries(TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="block text-sm">
        <span className="text-slate-500">Room</span>
        <input className={FIELD} list="rooms" value={form.room} maxLength={40} placeholder="Such as Living room" onChange={set('room')} />
        <datalist id="rooms">{rooms.map((r) => <option key={r} value={r} />)}</datalist>
      </label>
      <label className="block text-sm">
        <span className="text-slate-500">Notes</span>
        <textarea className={FIELD} rows={2} value={form.notes} maxLength={500} onChange={set('notes')} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.approved} onChange={set('approved')} className={CHECK} />
        <span>Approved: I know this device</span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.watch} onChange={set('watch')} className={CHECK} />
        <span>Alert me when it goes offline or comes back</span>
      </label>
      {(mqtt || form.homeAssistant) && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.homeAssistant} onChange={set('homeAssistant')} className={CHECK} />
          <span>Show it in Home Assistant</span>
        </label>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={state.busy} className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-60 px-3 py-1 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
          Save
        </button>
        <span role="status" className={`text-sm ${state.error ? 'text-offline' : 'text-slate-400'}`}>{state.text}</span>
      </div>
    </form>
  );
}

// Wake-on-LAN, and a check for common open ports with links to any web pages.
function Tools({ device }) {
  const [state, setState] = useState({ busy: false, text: '', error: false });

  async function run(path, working, done) {
    setState({ busy: true, text: working, error: false });
    try {
      await apiClient.post(`/devices/${encodeURIComponent(device.ip)}/${path}`, null, { timeout: 60000 });
      setState({ busy: false, text: done, error: false });
    } catch (error) {
      setState({ busy: false, text: error.response?.data?.message || 'That didn’t work.', error: true });
    }
  }

  const web = device.ports?.filter((p) => p.url) ?? [];
  const other = device.ports?.filter((p) => !p.url) ?? [];
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-2">
        {device.mac && (
          <button type="button" className={BUTTON} disabled={state.busy} onClick={() => run('wake', 'Sending…', 'Wake-up packet sent.')}>
            Wake
          </button>
        )}
        <button type="button" className={BUTTON} disabled={state.busy} onClick={() => run('ports', 'Checking ports…', 'Ports checked.')}>
          Check ports
        </button>
        <span role="status" className={`text-sm ${state.error ? 'text-offline' : 'text-slate-400'}`}>{state.text}</span>
      </div>
      {web.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {web.map((p) => (
            <li key={p.port}>
              <a href={p.url} target="_blank" rel="noreferrer" className="text-sky-400 underline hover:text-sky-300 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                {p.title || p.service}
              </a>{' '}
              <span className="text-slate-500 font-mono text-xs">{p.url}</span>
            </li>
          ))}
        </ul>
      )}
      {device.portsCheckedAt && (
        <p className="mt-2 text-sm">
          {device.ports?.length ? `Open: ${[...web, ...other].map((p) => `${p.port} ${p.service}`).join(', ')}` : 'No common ports open.'}{' '}
          <span className="text-slate-500">(checked {when(device.portsCheckedAt)})</span>
        </p>
      )}
    </div>
  );
}

// A week as 168 hourly blocks: green all online, red all offline, amber some of each.
function Timeline({ points }) {
  const now = Date.now() / 1000;
  const hours = Array.from({ length: 168 }, () => [0, 0]);
  for (const [t, up] of points) {
    const i = 167 - Math.floor((now - t) / 3600);
    if (i >= 0 && i < 168) hours[i][up ? 0 : 1] += 1;
  }
  const colour = ([on, off]) => (on + off === 0 ? '#1e293b' : off === 0 ? '#22c55e' : on === 0 ? '#ef4444' : '#f59e0b');
  return (
    <figure>
      <svg viewBox="0 0 168 8" preserveAspectRatio="none" className="w-full h-4 rounded" role="img" aria-label="Online over the last 7 days">
        {hours.map((h, i) => <rect key={i} x={i} y="0" width="1.02" height="8" fill={colour(h)} />)}
      </svg>
      <figcaption className="flex justify-between text-xs text-slate-500 mt-1"><span>7 days ago</span><span>now</span></figcaption>
    </figure>
  );
}

// Reply times of the last 48 answers
function ReplyChart({ points }) {
  const times = points.filter((p) => p[1] && p[2] !== null).slice(-48).map((p) => p[2]);
  if (times.length < 2) return null;
  const max = Math.max(...times, 1);
  const line = times.map((v, i) => `${(i / (times.length - 1)) * 100},${24 - (v / max) * 22}`).join(' ');
  return (
    <figure className="mt-2">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="w-full h-10" role="img" aria-label={`Reply times, up to ${Math.round(max)} ms`}>
        <polyline points={line} fill="none" stroke="#38bdf8" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="text-xs text-slate-500">Reply time, last {times.length} answers (highest {ms(max)})</figcaption>
    </figure>
  );
}

const HOUR_COLOURS = { 1: '#22c55e', 0: '#ef4444', '~': '#f59e0b', '.': '#1e293b' };

// A month, a row for each day and a block for each hour
function DayByDay({ days }) {
  if (!days?.length) return null;
  const label = (day) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm text-slate-300 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">Day by day, last 30 days</summary>
      <table className="w-full mt-2 text-xs">
        <thead className="text-slate-500 text-left">
          <tr>
            <th scope="col" className="font-normal pr-3">Day</th>
            <th scope="col" className="font-normal w-full"><span className="flex justify-between"><span>00:00</span><span>12:00</span><span>24:00</span></span></th>
            <th scope="col" className="font-normal pl-3 text-right">Online</th>
          </tr>
        </thead>
        <tbody>
          {[...days].reverse().map(({ day, uptime, hours }) => (
            <tr key={day}>
              <th scope="row" className="font-normal text-left whitespace-nowrap pr-3 py-0.5">{label(day)}</th>
              <td>
                <svg viewBox="0 0 24 4" preserveAspectRatio="none" className="w-full h-3 rounded-sm" aria-hidden="true">
                  {[...hours].map((h, i) => <rect key={i} x={i} y="0" width="0.92" height="4" fill={HOUR_COLOURS[h]} />)}
                </svg>
              </td>
              <td className="pl-3 text-right">{uptime}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function HistoryPanel({ device }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    apiClient.get(`/devices/${encodeURIComponent(device.ip)}/history`)
      .then(({ data: d }) => live && setData(d))
      .catch(() => live && setData({ points: [] }));
    return () => { live = false; };
  }, [device.ip, device.lastSeen, device.status]);

  if (!data) return <p className="text-sm text-slate-500">Loading history…</p>;
  if (!data.points.length) return <p className="text-sm text-slate-500">No history yet: it builds up with each scan.</p>;
  const pct = (v) => (v === null ? '—' : `${v}%`);
  return (
    <div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm mb-3">
        <div><dt className="text-slate-500 text-xs">Online, 24 hours</dt><dd>{pct(data.uptime24h)}</dd></div>
        <div><dt className="text-slate-500 text-xs">Online, 7 days</dt><dd>{pct(data.uptime7d)}</dd></div>
        <div><dt className="text-slate-500 text-xs">Online, 30 days</dt><dd>{pct(data.uptime30d)}</dd></div>
        <div>
          <dt className="text-slate-500 text-xs">Reply time</dt>
          <dd className={data.slow ? 'text-amber-400' : ''}>{ms(data.rtt)}{data.slow ? ', slow' : ''}</dd>
        </div>
      </dl>
      <Timeline points={data.points} />
      <ReplyChart points={data.points} />
      <DayByDay days={data.days} />
    </div>
  );
}

export default function DeviceDetailModal({ device, uplink, rooms, mqtt, onClose }) {
  useEffect(() => {
    if (!device) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [device, onClose]);

  if (!device) return null;
  const rows = [
    ['Type', TYPES[device.type] || TYPES.other],
    ['Hostname', device.hostname],
    ['Announces as', [device.discoveredName, device.mdnsHost && `${device.mdnsHost}.local`, device.netbiosName].filter(Boolean).join(', ')],
    ['Model', [device.manufacturer, device.model].filter(Boolean).join(' ')],
    ['MAC', device.mac, 'font-mono'],
    ['Vendor', device.vendor],
    ['First seen', device.firstSeen && when(device.firstSeen)],
    ['Last seen', device.lastSeen && when(device.lastSeen)],
    ['Source', device.source === 'unifi' ? 'UniFi' : 'Ping and ARP'],
    ['Connected through', uplink && `${uplink.displayName || uplink.ip}${device.connectionType ? ` (${device.connectionType === 'wired' ? 'cable' : 'Wi-Fi'})` : ''}`],
    ['Network', device.network],
  ].filter(([, value]) => value);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={device.displayName || device.ip}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg bg-slate-900 border border-slate-700 shadow-xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-start gap-3">
            <TypeIcon type={device.type} className="h-7 w-7 mt-0.5 text-slate-300" />
            <div>
              <h2 className="text-lg font-semibold">{device.displayName || <span className="font-mono">{device.ip}</span>}</h2>
              {device.displayName && <p className="text-sm font-mono text-slate-400">{device.ip}</p>}
              <p className={`text-sm capitalize ${STATUS_COLORS[device.status] || STATUS_COLORS.unknown}`}>
                {device.status || 'unknown'}
                {!device.approved && <span className="normal-case text-amber-400">, not approved</span>}
              </p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-100 text-xl leading-none rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
            ×
          </button>
        </div>

        <LabelForm key={`label-${device.ip}-${device.mac}`} device={device} rooms={rooms} mqtt={mqtt} />
        <Tools key={`tools-${device.ip}`} device={device} />

        <dl className="grid grid-cols-3 gap-y-2 text-sm mb-4">
          {rows.map(([label, value, cls]) => (
            <div key={label} className="contents">
              <dt className="text-slate-500">{label}</dt>
              <dd className={`col-span-2 break-words ${cls || ''}`}>{value}</dd>
            </div>
          ))}
        </dl>

        <h3 className="text-sm font-semibold text-slate-300 mb-2">History</h3>
        <HistoryPanel device={device} />
      </div>
    </div>
  );
}
