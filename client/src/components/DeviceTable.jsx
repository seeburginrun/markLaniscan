import { useMemo, useState } from 'react';
import { TYPES, TypeIcon } from '../deviceTypes.jsx';

const STATUS_STYLES = {
  online: 'bg-online/20 text-online border border-online/40',
  offline: 'bg-offline/20 text-offline border border-offline/40',
  unknown: 'bg-unknown/20 text-slate-300 border border-slate-500/40',
};

const ALL_COLUMNS = [
  { key: 'displayName', label: 'Name' },
  { key: 'type', label: 'Type' },
  { key: 'room', label: 'Room' },
  { key: 'ip', label: 'IP Address' },
  { key: 'mac', label: 'MAC Address' },
  { key: 'vendor', label: 'Vendor' },
  { key: 'status', label: 'Status' },
  { key: 'rtt', label: 'Reply' },
  { key: 'lastSeen', label: 'Last Seen' },
];

// IP addresses sort by number (192.168.1.2 before 192.168.1.10), reply times as numbers, the rest as text
function sortValue(d, key) {
  if (key === 'ip') return (d.ip || '').split('.').map((n) => n.padStart(3, '0')).join('.');
  if (key === 'rtt') return d.rtt ?? Infinity;
  if (key === 'type') return TYPES[d.type] || '';
  return (d[key] || '').toString().toLowerCase();
}

export default function DeviceTable({ devices, onSelect }) {
  const [sortKey, setSortKey] = useState('ip');
  const [sortAsc, setSortAsc] = useState(true);

  const showRoom = devices.some((d) => d.room);
  const columns = ALL_COLUMNS.filter((c) => c.key !== 'room' || showRoom);

  const sorted = useMemo(() => {
    const copy = [...devices];
    copy.sort((a, b) => {
      const av = sortValue(a, sortKey);
      const bv = sortValue(b, sortKey);
      if (av < bv) return sortAsc ? -1 : 1;
      if (av > bv) return sortAsc ? 1 : -1;
      return 0;
    });
    return copy;
  }, [devices, sortKey, sortAsc]);

  function toggleSort(key) {
    if (key === sortKey) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  return (
    <div className="overflow-x-auto rounded-md border border-slate-800">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-900 text-slate-400 text-xs uppercase">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                onClick={() => toggleSort(col.key)}
                className="px-3 py-2 text-left cursor-pointer select-none whitespace-nowrap hover:text-slate-200"
              >
                {col.label} {sortKey === col.key ? (sortAsc ? '▲' : '▼') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {sorted.map((d) => (
            <tr
              key={d.ip}
              onClick={() => onSelect(d)}
              className="cursor-pointer hover:bg-slate-800/60 transition-colors"
            >
              <td className="px-3 py-2">
                <span className="flex items-center gap-2">
                  {d.displayName || '—'}
                  {!d.approved && <span className="rounded border border-amber-500/40 px-1.5 text-[11px] text-amber-400 whitespace-nowrap">not approved</span>}
                </span>
              </td>
              <td className="px-3 py-2 text-slate-400">
                <span className="flex items-center gap-2 whitespace-nowrap"><TypeIcon type={d.type} />{TYPES[d.type] || TYPES.other}</span>
              </td>
              {showRoom && <td className="px-3 py-2 text-slate-400">{d.room || '—'}</td>}
              <td className="px-3 py-2 font-mono">{d.ip}</td>
              <td className="px-3 py-2 font-mono text-slate-400">{d.mac || '—'}</td>
              <td className="px-3 py-2 text-slate-400">{d.vendor || '—'}</td>
              <td className="px-3 py-2">
                <span className={`px-2 py-0.5 rounded-full text-xs capitalize ${STATUS_STYLES[d.status] || STATUS_STYLES.unknown}`}>
                  {d.status || 'unknown'}
                </span>
              </td>
              <td className={`px-3 py-2 whitespace-nowrap ${d.slow ? 'text-amber-400' : 'text-slate-400'}`}>
                {d.rtt === null || d.rtt === undefined || d.status === 'offline' ? '—' :`${d.rtt < 1 ? '<1' : Math.round(d.rtt)} ms${d.slow ? ', slow' : ''}`}
              </td>
              <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                {d.lastSeen ? new Date(d.lastSeen).toLocaleTimeString() : '—'}
              </td>
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-8 text-center text-slate-500">
                No devices match. Run a scan, or change the filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
