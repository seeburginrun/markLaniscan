import { useMemo, useState } from 'react';
import Header from './components/Header.jsx';
import StatsBar from './components/StatsBar.jsx';
import SearchBar from './components/SearchBar.jsx';
import ViewToggle from './components/ViewToggle.jsx';
import DeviceTable from './components/DeviceTable.jsx';
import NetworkGraph from './components/NetworkGraph.jsx';
import DeviceDetailModal from './components/DeviceDetailModal.jsx';
import { useDevices } from './hooks/useDevices.js';

export default function App() {
  const { devices, history, connected, scanState, stats, triggerScan } = useDevices();
  const [view, setView] = useState('map');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return devices;
    return devices.filter(
      (d) => [d.ip, d.hostname, d.name, d.notes].some((v) => v?.toLowerCase().includes(term))
    );
  }, [devices, search]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header connected={connected} />
      <StatsBar stats={stats} scanState={scanState} onScan={triggerScan} />
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between px-4 py-3">
        <ViewToggle view={view} onChange={setView} />
        <SearchBar value={search} onChange={setSearch} />
      </div>
      <main className="flex-1 px-4 pb-6">
        {view === 'map' ? (
          <NetworkGraph devices={filtered} onSelect={setSelected} />
        ) : (
          <DeviceTable devices={filtered} onSelect={setSelected} />
        )}
      </main>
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
