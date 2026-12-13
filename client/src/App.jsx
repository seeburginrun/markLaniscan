import { useEffect, useMemo, useState } from 'react';
import Header from './components/Header.jsx';
import StatsBar from './components/StatsBar.jsx';
import SearchBar from './components/SearchBar.jsx';
import ViewToggle from './components/ViewToggle.jsx';
import DeviceTable from './components/DeviceTable.jsx';
import NetworkGraph from './components/NetworkGraph.jsx';
import DeviceDetailModal from './components/DeviceDetailModal.jsx';
import SettingsPage from './components/SettingsPage.jsx';
import { useDevices } from './hooks/useDevices.js';

const pageFromHash = () => (window.location.hash === '#settings' ? 'settings' : 'devices');

export default function App() {
  const { devices, history, connected, scanState, stats, triggerScan } = useDevices();
  const [view, setView] = useState('map');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(pageFromHash);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return devices;
    return devices.filter(
      (d) => [d.ip, d.hostname, d.name, d.notes].some((v) => v?.toLowerCase().includes(term))
    );
  }, [devices, search]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header connected={connected} page={page} />
      {page === 'settings' ? (
        <main className="flex-1 px-4 py-6">
          <SettingsPage />
        </main>
      ) : (
        <>
      <StatsBar stats={stats} scanState={scanState} onScan={triggerScan} />
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between px-4 py-3">
        <ViewToggle view={view} onChange={setView} />
        <div className="flex items-center gap-3">
          <a href={`${import.meta.env.VITE_API_URL || '/api'}/devices.csv`} download className="text-sm text-slate-300 underline hover:text-white whitespace-nowrap rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
            Export CSV
          </a>
          <SearchBar value={search} onChange={setSearch} />
        </div>
      </div>
      <main className="flex-1 px-4 pb-6">
        {view === 'map' ? (
          <NetworkGraph devices={filtered} onSelect={setSelected} />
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
      <DeviceDetailModal device={selected && (devices.find((d) => d.ip === selected.ip) || selected)} history={history} onClose={() => setSelected(null)} />
    </div>
  );
}
