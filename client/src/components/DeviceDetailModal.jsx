import { useState } from 'react';
import { apiClient } from '../api/client.js';

const STATUS_COLORS = { online: 'text-online', offline: 'text-offline', unknown: 'text-slate-400' };

// Your own name and notes for the device, saved on the server.
function LabelForm({ device }) {
  const [name, setName] = useState(device.name || '');
  const [notes, setNotes] = useState(device.notes || '');
  const [state, setState] = useState({ busy: false, text: '', error: false });

  async function save(event) {
    event.preventDefault();
    setState({ busy: true, text: 'Saving…', error: false });
    try {
      await apiClient.put(`/devices/${encodeURIComponent(device.ip)}/label`, { name, notes });
      setState({ busy: false, text: 'Saved.', error: false });
    } catch (error) {
      setState({ busy: false, text: error.response?.data?.message || 'Not saved.', error: true });
    }
  }

  const field = 'w-full rounded bg-slate-800 border border-slate-700 px-2 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';
  return (
    <form onSubmit={save} className="space-y-2 mb-4">
      <label className="block text-sm">
        <span className="text-slate-500">Name</span>
        <input className={field} value={name} maxLength={60} placeholder={device.hostname || 'Such as Kitchen Pi'} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block text-sm">
        <span className="text-slate-500">Notes</span>
        <textarea className={field} rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={state.busy} className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-60 px-3 py-1 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
          Save
        </button>
        <span role="status" className={`text-sm ${state.error ? 'text-offline' : 'text-slate-400'}`}>{state.text}</span>
      </div>
    </form>
  );
}

export default function DeviceDetailModal({ device, history, onClose }) {
  if (!device) return null;
  const pingHistory = history?.[device.ip] || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-lg bg-slate-900 border border-slate-700 shadow-xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold">{device.name || <span className="font-mono">{device.ip}</span>}</h2>
            {device.name && <p className="text-sm font-mono text-slate-400">{device.ip}</p>}
            <p className={`text-sm capitalize ${STATUS_COLORS[device.status] || STATUS_COLORS.unknown}`}>
              {device.status || 'unknown'}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100 text-xl leading-none">
            ×
          </button>
        </div>

        <LabelForm key={device.ip} device={device} />

        <dl className="grid grid-cols-3 gap-y-2 text-sm mb-4">
          <dt className="text-slate-500">Hostname</dt>
          <dd className="col-span-2">{device.hostname || 'Unknown'}</dd>
          <dt className="text-slate-500">MAC</dt>
          <dd className="col-span-2 font-mono">{device.mac || 'Unknown'}</dd>
          <dt className="text-slate-500">Vendor</dt>
          <dd className="col-span-2">{device.vendor || 'Unknown'}</dd>
          <dt className="text-slate-500">Last Seen</dt>
          <dd className="col-span-2">{device.lastSeen ? new Date(device.lastSeen).toLocaleString() : '—'}</dd>
          <dt className="text-slate-500">Source</dt>
          <dd className="col-span-2 capitalize">{device.source === 'unifi' ? 'UniFi Controller' : device.source || 'Ping/ARP'}</dd>
          {device.connectionType && (
            <>
              <dt className="text-slate-500">Connection</dt>
              <dd className="col-span-2 capitalize">{device.connectionType}</dd>
            </>
          )}
          {device.network && (
            <>
              <dt className="text-slate-500">Network</dt>
              <dd className="col-span-2">{device.network}</dd>
            </>
          )}
        </dl>

        <div>
          <h3 className="text-xs uppercase tracking-wide text-slate-500 mb-2">Ping History</h3>
          {pingHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No history yet — run another scan.</p>
          ) : (
            <ul className="space-y-1 max-h-40 overflow-y-auto text-sm">
              {[...pingHistory].reverse().map((entry, idx) => (
                <li key={idx} className="flex items-center justify-between">
                  <span className={`capitalize ${STATUS_COLORS[entry.status] || STATUS_COLORS.unknown}`}>
                    {entry.status}
                  </span>
                  <span className="text-slate-500">{new Date(entry.timestamp).toLocaleTimeString()}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
