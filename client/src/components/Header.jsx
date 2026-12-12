export default function Header({ connected }) {
  return (
    <header className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900/60">
      <div>
        <h1 className="text-lg sm:text-xl font-semibold tracking-tight">markLaniscan</h1>
        <p className="text-xs text-slate-400">LAN Scanner &amp; Network Mapper</p>
      </div>
      <div className="flex items-center gap-2 text-xs">
        <span className={`h-2 w-2 rounded-full ${connected ? 'bg-online' : 'bg-offline'}`} />
        <span className="text-slate-400">{connected ? 'Live' : 'Disconnected'}</span>
      </div>
    </header>
  );
}
