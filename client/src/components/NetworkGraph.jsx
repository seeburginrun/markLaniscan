import { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';

const STATUS_COLORS = { online: '#22c55e', offline: '#ef4444', unknown: '#9ca3af' };

const LAYOUT = { name: 'cose', animate: true, randomize: false, fit: true, padding: 40 };

export default function NetworkGraph({ devices, onSelect }) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Initialize the Cytoscape instance once. Devices are as a "gateway" hub
  // node with a force-directed (cose) layout spreading discovered hosts
  // around it.
  useEffect(() => {
    if (!containerRef.current) return undefined;

    const cy = cytoscape({
      container: containerRef.current,
      elements: [{ data: { id: 'gateway', label: 'Gateway' }, classes: 'gateway' }],
      style: [
        {
          selector: 'node',
          style: {
            'background-color': (ele) => STATUS_COLORS[ele.data('status')] || STATUS_COLORS.unknown,
            label: 'data(label)',
            color: '#e2e8f0',
            'font-size': 9,
            'text-valign': 'bottom',
            'text-margin-y': 4,
            width: 28,
            height: 28,
            'border-width': 2,
            'border-color': '#1e293b',
          },
        },
        {
          selector: 'node.gateway',
          style: {
            'background-color': '#6366f1',
            width: 42,
            height: 42,
            'font-size': 11,
            'font-weight': 'bold',
            'border-color': '#4338ca',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.5,
            'line-color': '#334155',
            'curve-style': 'straight',
            'target-arrow-shape': 'none',
          },
        },
      ],
      layout: LAYOUT,
      wheelSensitivity: 0.2,
    });

    cy.on('tap', 'node', (evt) => {
      const id = evt.target.id();
      if (id === 'gateway') return;
      const device = evt.target.data('device');
      if (device) onSelectRef.current(device);
    });

    cyRef.current = cy;
    return () => cy.destroy();
  }, []);

  // Diff the devices list against current graph nodes: add new nodes
  // (animated in), update status/label on existing ones, and drop any that
  // are no longer present.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const desiredIds = new Set(devices.map((d) => d.ip));
    let structureChanged = false;

    devices.forEach((device) => {
      const label = device.name || device.hostname || device.ip;
      const existing = cy.getElementById(device.ip);
      if (existing.nonempty()) {
        existing.data({ status: device.status, label, device });
      } else {
        structureChanged = true;
        cy.add([
          { data: { id: device.ip, label, status: device.status, device }, classes: 'device' },
          { data: { id: `gateway-${device.ip}`, source: 'gateway', target: device.ip } },
        ]);
        const node = cy.getElementById(device.ip);
        node.style('opacity', 0);
        node.animate({ style: { opacity: 1 } }, { duration: 500 });
      }
    });

    cy.nodes().forEach((node) => {
      if (node.id() !== 'gateway' && !desiredIds.has(node.id())) {
        structureChanged = true;
        cy.remove(node);
      }
    });

    if (structureChanged) {
      cy.layout(LAYOUT).run();
    }
  }, [devices]);

  return (
    <div
      ref={containerRef}
      className="w-full h-[60vh] sm:h-[70vh] rounded-md border border-slate-800 bg-slate-950"
    />
  );
}
