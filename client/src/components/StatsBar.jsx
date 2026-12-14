function Stat({ label, value, colorClass = 'text-slate-100' }) {
  return (
    <div className="flex flex-col">
      <span className="text-[10px] uppercase tracking-wide text-slate-500">{label}</span>
      <span className={`font-semibold ${colorClass}`}>{value}</span>
    </div>
  );
}

function unifiBadge(unifi) {
  if (!unifi?.enabled) return { label: 'Off', colorClass: 'text-slate-500', dotClass: 'bg-slate-600' };
  if (unifi.connected) return { label: 'Connected', colorClass: 'text-online', dotClass: 'bg-online' };
  if (!unifi.lastError && !unifi.lastSyncAt) return { label: 'Not checked yet', colorClass: 'text-slate-500', dotClass: 'bg-slate-600' };
  return { label: unifi.lastError || 'Error', colorClass: 'text-offline', dotClass: 'bg-offline' };
}

export default function StatsBar({ stats, notApproved = 0, scanState, onScan, onShowNotApproved }) {
  const total = stats?.totalDevices ?? 0;
  const online = stats?.online ?? 0;
  const offline = stats?.offline ?? 0;
  const lastScan = stats?.lastScanAt ? new Date(stats.lastScanAt).toLocaleString() : 'Never';
  const unifi = unifiBadge(stats?.unifi);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 bg-slate-900/40 border-b border-slate-800">
      <div className="flex flex-wrap gap-4 text-sm flex-1">
        <Stat label="Devices" value={total} />
        <Stat label="Online" value={online} colorClass="text-online" />
        <Stat label="Offline" value={offline} colorClass="text-offline" />
        <button type="button" onClick={onShowNotApproved} className="text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" title="Show devices you haven't approved">
          <Stat label="Not approved" value={notApproved} colorClass={notApproved ? 'text-amber-400 underline' : 'text-slate-100'} />
        </button>
        <Stat label="Last Scan" value={lastScan} />
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wide text-slate-500">UniFi</span>
          <span className={`flex items-center gap-1.5 font-semibold ${unifi.colorClass}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${unifi.dotClass}`} />
            <span className="truncate max-w-[10rem]" title={unifi.label}>{unifi.label}</span>
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1 min-w-[180px]">
        <button
          onClick={onScan}
          disabled={scanState.scanning}
          className="px-4 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:cursor-not-allowed text-sm font-medium transition-colors"
        >
          {scanState.scanning ? `Scanning… ${scanState.percent}%` : 'Scan Now'}
        </button>
        {scanState.scanning && (
          <div className="h-1.5 w-full bg-slate-800 rounded overflow-hidden">
            <div
              className="h-full bg-indigo-500 transition-all duration-200"
              style={{ width: `${scanState.percent}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
