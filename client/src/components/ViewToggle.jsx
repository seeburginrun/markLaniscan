export default function ViewToggle({ view, onChange }) {
  return (
    <div className="flex rounded-md overflow-hidden border border-slate-700 text-sm w-fit">
      {['map', 'list'].map((v) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`px-3 py-1.5 whitespace-nowrap ${
            view === v ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          {v === 'map' ? 'Network Map' : 'Device List'}
        </button>
      ))}
    </div>
  );
}
