import { useCallback, useEffect, useMemo, useState } from 'react';
import Header from './components/Header.jsx';
import StatsBar from './components/StatsBar.jsx';
import SearchBar from './components/SearchBar.jsx';
import ViewToggle from './components/ViewToggle.jsx';
import DeviceTable from './components/DeviceTable.jsx';
import NetworkGraph from './components/NetworkGraph.jsx';
import DeviceDetailModal from './components/DeviceDetailModal.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import { useDevices } from './hooks/useDevices.js';
import { apiClient } from './api/client.js';
import { TYPES } from './deviceTypes.jsx';

const pageFromHash = () => (window.location.hash === '#settings' ? 'settings' : 'devices');
const SELECT = 'rounded bg-slate-800 border border-slate-700 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';

// Problems the last scan found, such as two devices claiming one address
function Conflicts({ conflicts }) {
  if (!conflicts?.length) return null;
  return (
    <div role="alert" className="mx-4 mt-3 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm">
      <p className="font-semibold text-amber-300">{conflicts.length === 1 ? 'A network conflict' : `${conflicts.length} network conflicts`}</p>
      <ul className="mt-1 list-disc pl-5 text-slate-200">
        {conflicts.map((c) => <li key={c.key}>{c.message}</li>)}
      </ul>
    </div>
  );
}

function NoPassword() {
  return (
    <div className="mx-4 mt-3 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm">
      <p className="font-semibold text-amber-300">No password is set</p>
      <p className="mt-1 text-slate-200">
        Anyone on your network can see every device here and change the settings. To turn sign-in on, set <code>ADMIN_PASSWORD</code>{' '}
        on the container (<b>Admin password</b> in Unraid), then restart it.
      </p>
    </div>
  );
}

export default function App() {
  const { devices, connected, scanState, stats, triggerScan } = useDevices();
  const [view, setView] = useState('map');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [approval, setApproval] = useState('');
  const [room, setRoom] = useState('');
  const [byRoom, setByRoom] = useState(false);
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(pageFromHash);
  const [approving, setApproving] = useState(false);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return devices.filter((d) => (!type || d.type === type)
      && (!room || (room === '-' ? !d.room : d.room === room))
      && (!approval || (approval === 'no') === !d.approved)
      && (!term || [d.ip, d.displayName, d.hostname, d.name, d.notes, d.room, d.vendor, d.model, d.mac]
        .some((v) => v?.toLowerCase().includes(term))));
  }, [devices, search, type, approval, room]);

  const notApproved = devices.filter((d) => !d.approved).length;
  const typesPresent = useMemo(() => Object.keys(TYPES).filter((t) => devices.some((d) => d.type === t)), [devices]);
  const rooms = useMemo(() => [...new Set(devices.map((d) => d.room).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [devices]);
  const current = selected && (devices.find((d) => d.ip === selected.ip) || selected);
  const uplink = current?.uplinkId ? devices.find((d) => d.unifiId === current.uplinkId) : null;
  const close = useCallback(() => setSelected(null), []);

  async function approveAll() {
    if (!window.confirm(`Approve all ${devices.length} devices you have now? New devices will still show as not approved.`)) return;
    setApproving(true);
    try {
      await apiClient.post('/devices/approve-all');
    } finally {
      setApproving(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header connected={connected} page={page} />
      {stats?.signIn === false && <NoPassword />}
      {page === 'settings' ? (
        <main className="flex-1 px-4 py-6">
          <SettingsPage />
        </main>
      ) : (
        <>
          <StatsBar stats={stats} notApproved={notApproved} scanState={scanState} onScan={triggerScan} onShowNotApproved={() => setApproval('no')} />
          <Conflicts conflicts={stats?.conflicts} />
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between px-4 py-3">
            <ViewToggle view={view} onChange={setView} />
            <div className="flex flex-wrap items-center gap-3">
              <label className="sr-only" htmlFor="type-filter">Type</label>
              <select id="type-filter" className={SELECT} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All types</option>
                {typesPresent.map((t) => <option key={t} value={t}>{TYPES[t]}</option>)}
              </select>
              {rooms.length > 0 && (
                <>
                  <label className="sr-only" htmlFor="room-filter">Room</label>
                  <select id="room-filter" className={SELECT} value={room} onChange={(e) => setRoom(e.target.value)}>
                    <option value="">All rooms</option>
                    {rooms.map((r) => <option key={r} value={r}>{r}</option>)}
                    <option value="-">No room set</option>
                  </select>
                </>
              )}
              {rooms.length > 0 && view === 'map' && (
                <label className="flex items-center gap-2 text-sm whitespace-nowrap">
                  <input type="checkbox" className="accent-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" checked={byRoom} onChange={(e) => setByRoom(e.target.checked)} />
                  Group by room
                </label>
              )}
              <label className="sr-only" htmlFor="approval-filter">Approval</label>
              <select id="approval-filter" className={SELECT} value={approval} onChange={(e) => setApproval(e.target.value)}>
                <option value="">Approved or not</option>
                <option value="no">Not approved ({notApproved})</option>
                <option value="yes">Approved</option>
              </select>
              {approval === 'no' && notApproved > 0 && (
                <button type="button" disabled={approving} onClick={approveAll} className="rounded border border-slate-600 hover:bg-slate-800 disabled:opacity-60 px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                  Approve all
                </button>
              )}
              <a href={`${import.meta.env.VITE_API_URL || '/api'}/devices.csv`} download className="text-sm text-slate-300 underline hover:text-white whitespace-nowrap rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                Export CSV
              </a>
              <SearchBar value={search} onChange={setSearch} />
            </div>
          </div>
          <main className="flex-1 px-4 pb-6">
            {view === 'map' ? (
              <NetworkGraph devices={filtered} byRoom={byRoom && rooms.length > 0} onSelect={setSelected} />
            ) : (
              <DeviceTable devices={filtered} onSelect={setSelected} />
            )}
          </main>
        </>
      )}
      <footer className="px-4 pb-4 text-xs text-slate-500">
        <a className="underline hover:text-slate-300" href="https://github.com/seeburginrun/markLaniscan">
          markLaniscan by seeburginrun
        </a>{' '}
        (source code, AGPL-3.0)
      </footer>
      <DeviceDetailModal device={current} uplink={uplink} rooms={rooms} mqtt={Boolean(stats?.mqtt)} onClose={close} />
    </div>
  );
}
