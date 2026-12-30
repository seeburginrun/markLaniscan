import { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';
import { iconUrl } from '../deviceTypes.jsx';

const STATUS_COLORS = { online: '#22c55e', offline: '#ef4444', unknown: '#9ca3af' };

const LAYOUT = { name: 'cose', animate: true, randomize: false, fit: true, padding: 40, idealEdgeLength: () => 70, nodeRepulsion: () => 9000 };

// The layout as UniFi sees it: the router, its switches and access points, and each
// device under the one it's connected through. Without UniFi, a "Network" hub in the middle.
export function topology(devices) {
  const router = devices.find((d) => d.unifiRole === 'gateway') || null;
  const rootId = router ? router.ip : 'hub';
  const byUnifiId = new Map(devices.filter((d) => d.unifiId).map((d) => [d.unifiId, d]));
  const parentOf = new Map();
  for (const d of devices) {
    if (d === router) continue;
    const parent = byUnifiId.get(d.uplinkId)?.ip;
    parentOf.set(d.ip, parent && parent !== d.ip ? parent : rootId);
  }
  // UniFi can name two devices as each other's uplink (a switch behind an access point
  // and back). A loop never reaches the router, so its switch is hung off the router.
  for (const start of parentOf.keys()) {
    const seen = [];
    for (let ip = start; parentOf.has(ip); ip = parentOf.get(ip)) {
      if (seen.includes(ip)) {
        const loop = seen.slice(seen.indexOf(ip)).map((x) => devices.find((d) => d.ip === x));
        const cut = loop.find((d) => d.unifiRole === 'switch') ?? loop[0];
        parentOf.set(cut.ip, rootId);
        break;
      }
      seen.push(ip);
    }
  }
  const edges = [...parentOf].map(([ip, parent]) => ({ id: `${parent}->${ip}`, source: parent, target: ip }));
  return { rootId, needsHub: !router, edges };
}

const roomId = (room) => `room:${room}`;

export default function NetworkGraph({ devices, byRoom = false, onSelect }) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!containerRef.current) return undefined;

    const cy = cytoscape({
      container: containerRef.current,
      elements: [],
      style: [
        {
          selector: 'node',
          style: {
            'background-color': '#0f172a',
            'background-image': 'data(icon)',
            'background-width': '58%',
            'background-height': '58%',
            label: 'data(label)',
            color: '#e2e8f0',
            'font-size': 9,
            'text-valign': 'bottom',
            'text-margin-y': 4,
            'text-wrap': 'ellipsis',
            'text-max-width': 90,
            width: 30,
            height: 30,
            'border-width': 3,
            'border-color': (ele) => STATUS_COLORS[ele.data('status')] || STATUS_COLORS.unknown,
            'border-style': (ele) => (ele.data('approved') ? 'solid' : 'dashed'),
          },
        },
        {
          selector: 'node.kit',
          style: { width: 44, height: 44, 'font-size': 11, 'font-weight': 'bold', 'background-color': '#1e1b4b' },
        },
        {
          selector: 'node.hub',
          style: { 'background-color': '#6366f1', 'border-color': '#4338ca', 'border-style': 'solid', width: 42, height: 42, 'font-size': 11, 'font-weight': 'bold' },
        },
        {
          selector: 'node.room',
          style: {
            shape: 'round-rectangle', 'background-color': '#1e293b', 'background-opacity': 0.45, 'background-image': 'none', 'border-width': 1,
            'border-color': '#475569', 'border-style': 'solid', padding: 14, 'text-valign': 'top', 'text-margin-y': -4, 'font-size': 12, 'text-max-width': 200,
          },
        },
        {
          selector: 'edge',
          style: { width: 1.5, 'line-color': '#334155', 'curve-style': 'straight', 'target-arrow-shape': 'none' },
        },
        {
          selector: 'edge.wifi',
          style: { 'line-style': 'dashed', 'line-dash-pattern': [4, 3] },
        },
      ],
      layout: LAYOUT,
      wheelSensitivity: 0.2,
    });

    cy.on('tap', 'node', (evt) => {
      const device = evt.target.data('device');
      if (device) onSelectRef.current(device);
    });

    cyRef.current = cy;
    return () => cy.destroy();
  }, []);

  // Diff the devices against the graph: add, update and drop nodes and edges,
  // and lay it out again only when something was added or dropped.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const { needsHub, edges } = topology(devices);
    let structureChanged = false;

    const hub = cy.getElementById('hub');
    if (needsHub && hub.empty()) {
      cy.add({ data: { id: 'hub', label: 'Network', icon: iconUrl('router'), approved: true }, classes: 'hub' });
      structureChanged = true;
    } else if (!needsHub && hub.nonempty()) {
      cy.remove(hub);
      structureChanged = true;
    }

    // A box for each room, with its devices inside
    const parentFor = (device) => (byRoom && device.room ? roomId(device.room) : null);
    const rooms = new Set(devices.map(parentFor).filter(Boolean));
    for (const id of rooms) {
      if (cy.getElementById(id).empty()) cy.add({ data: { id, label: id.slice(5), approved: true }, classes: 'room' });
    }

    const desired = new Set(devices.map((d) => d.ip));
    devices.forEach((device) => {
      const data = {
        status: device.status,
        label: device.displayName || device.ip,
        icon: iconUrl(device.type),
        approved: device.approved,
        device,
      };
      const existing = cy.getElementById(device.ip);
      if (existing.nonempty()) {
        existing.data(data);
        existing.classes(device.unifiRole ? 'kit' : '');
        const parent = parentFor(device);
        if ((existing.data('parent') ?? null) !== parent) {
          existing.move({ parent });
          structureChanged = true;
        }
      } else {
        structureChanged = true;
        cy.add({ data: { id: device.ip, ...data, ...(parentFor(device) ? { parent: parentFor(device) } : {}) }, classes: device.unifiRole ? 'kit' : '' });
        const node = cy.getElementById(device.ip);
        node.style('opacity', 0);
        node.animate({ style: { opacity: 1 } }, { duration: 500 });
      }
    });
    cy.nodes().forEach((node) => {
      if (node.id() !== 'hub' && !node.hasClass('room') && !desired.has(node.id())) {
        structureChanged = true;
        cy.remove(node);
      }
    });
    cy.nodes('.room').forEach((node) => { if (!rooms.has(node.id())) cy.remove(node); }); // last: removing a box removes what's in it

    const wanted = new Map(edges.map((e) => [e.id, e]));
    cy.edges().forEach((edge) => {
      if (!wanted.has(edge.id())) {
        structureChanged = true;
        cy.remove(edge);
      }
    });
    const byIp = new Map(devices.map((d) => [d.ip, d]));
    for (const e of wanted.values()) {
      if (cy.getElementById(e.id).empty()) {
        structureChanged = true;
        cy.add({ data: e, classes: byIp.get(e.target)?.connectionType === 'wireless' ? 'wifi' : '' });
      }
    }

    if (structureChanged) cy.layout(LAYOUT).run();
  }, [devices, byRoom]);

  return (
    <figure>
      <div
        ref={containerRef}
        className="w-full h-[60vh] sm:h-[70vh] rounded-md border border-slate-800 bg-slate-950"
      />
      <figcaption className="mt-2 text-xs text-slate-500">
        Green ring: online. Red ring: offline. Dashed ring: not approved. Dashed line: Wi-Fi. Larger circles are UniFi’s router, switches and access points.
      </figcaption>
    </figure>
  );
}
