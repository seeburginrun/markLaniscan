// Device types (the server guesses them: server/src/deviceType.js) and a line icon for each.
export const TYPES = {
  router: 'Router',
  network: 'Switch or access point',
  computer: 'Computer',
  phone: 'Phone or tablet',
  tv: 'TV or streamer',
  speaker: 'Speaker',
  printer: 'Printer',
  camera: 'Camera',
  console: 'Games console',
  'smart-home': 'Smart home',
  server: 'Server or NAS',
  other: 'Other',
};

// 24 x 24 outlines, drawn with a 2px stroke
const SHAPES = {
  router: '<rect x="2" y="13" width="20" height="8" rx="2"/><path d="M6 17h.01M10 17h.01M15 13V7M18.5 4.5a5 5 0 0 0-7 0"/>',
  network: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M1.5 9a15 15 0 0 1 21 0"/><circle cx="12" cy="20" r="1"/>',
  computer: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/>',
  speaker: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/>',
  printer: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  camera: '<path d="m22 8-6 4 6 4V8z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  console: '<rect x="2" y="6" width="20" height="12" rx="6"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>',
  'smart-home': '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-6h6v6"/>',
  server: '<rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><path d="M6 7h.01M6 17h.01"/>',
  other: '<circle cx="12" cy="12" r="9"/><path d="M12 12h.01"/>',
};

const svg = (type, color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SHAPES[type] || SHAPES.other}</svg>`;

// For the map: the icon as an image address
export const iconUrl = (type, color = '#e2e8f0') => `data:image/svg+xml;utf8,${encodeURIComponent(svg(type, color))}`;

// For the page. The shapes are fixed strings above, never device data.
export function TypeIcon({ type, className = 'h-4 w-4' }) {
  return (
    <span
      className={`inline-block shrink-0 ${className}`}
      role="img"
      aria-label={TYPES[type] || TYPES.other}
      title={TYPES[type] || TYPES.other}
      dangerouslySetInnerHTML={{ __html: svg(type, 'currentColor') }}
    />
  );
}
