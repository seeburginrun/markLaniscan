const LINK = 'px-2 py-1 rounded text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';

export default function Header({ connected, page }) {
  return (
    <header className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900/60">
      <div>
        <h1 className="text-lg sm:text-xl font-semibold tracking-tight">markLaniscan</h1>
        <p className="text-xs text-slate-400">LAN Scanner &amp; Network Mapper</p>
      </div>
      <nav className="flex items-center gap-1 ml-auto mr-4" aria-label="Pages">
        <a href="#" aria-current={page === 'devices' ? 'page' : undefined} className={`${LINK} ${page === 'devices' ? 'text-white bg-slate-800' : 'text-slate-400 hover:text-white'}`}>Devices</a>
        <a href="#settings" aria-current={page === 'settings' ? 'page' : undefined} className={`${LINK} ${page === 'settings' ? 'text-white bg-slate-800' : 'text-slate-400 hover:text-white'}`}>Settings</a>
      </nav>
      <div className="flex items-center gap-2 text-xs">
        <span className={`h-2 w-2 rounded-full ${connected ? 'bg-online' : 'bg-offline'}`} />
        <span className="text-slate-400">{connected ? 'Live' : 'Disconnected'}</span>
      </div>
    </header>
  );
}
