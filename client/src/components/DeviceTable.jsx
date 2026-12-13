import { useMemo, useState } from 'react';

const STATUS_STYLES = {
  online: 'bg-online/20 text-online border border-online/40',
  offline: 'bg-offline/20 text-offline border border-offline/40',
  unknown: 'bg-unknown/20 text-slate-300 border border-slate-500/40',
};

const COLUMNS = [
  { key: 'ip', label: 'IP Address' },
  { key: 'mac', label: 'MAC Address' },
  { key: 'hostname', label: 'Name' },
  { key: 'vendor', label: 'Vendor' },
  { key: 'status', label: 'Status' },
  { key: 'lastSeen', label: 'Last Seen' },
];

export default function DeviceTable({ devices, onSelect }) {
  const [sortKey, setSortKey] = useState('ip');
  const [sortAsc, setSortAsc] = useState(true);

  const sorted = useMemo(() => {
    const copy = [...devices];
    copy.sort((a, b) => {
      // IP addresses sort by number (192.168.1.2 before 192.168.1.10), the rest as text
      const key = (d) => (sortKey === 'ip'
        ? (d.ip || '').split('.').map((n) => n.padStart(3, '0')).join('.')
        : ((sortKey === 'hostname' ? d.name || d.hostname : d[sortKey]) || '').toString().toLowerCase());
      const av = key(a);
      const bv = key(b);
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
            {COLUMNS.map((col) => (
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
              <td className="px-3 py-2 font-mono">{d.ip}</td>
              <td className="px-3 py-2 font-mono text-slate-400">{d.mac || '—'}</td>
              <td className="px-3 py-2">{d.name || d.hostname || '—'}</td>
              <td className="px-3 py-2 text-slate-400">{d.vendor || '—'}</td>
              <td className="px-3 py-2">
                <span className={`px-2 py-0.5 rounded-full text-xs capitalize ${STATUS_STYLES[d.status] || STATUS_STYLES.unknown}`}>
                  {d.status || 'unknown'}
                </span>
              </td>
              <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                {d.lastSeen ? new Date(d.lastSeen).toLocaleTimeString() : '—'}
              </td>
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-slate-500">
                No devices found yet. Run a scan to get started.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
