import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client.js';
import { socket } from '../api/socket.js';

// Centralizes device state: initial REST fetch + live updates over
// WebSocket. Each device's history comes from the server (GET /devices/:ip/history).
export function useDevices() {
  const [devices, setDevices] = useState({}); // keyed by ip
  const [connected, setConnected] = useState(socket.connected);
  const [scanState, setScanState] = useState({ scanning: false, percent: 0, total: 0, completed: 0 });
  const [stats, setStats] = useState(null);

  const upsertDevice = useCallback((device) => {
    setDevices((prev) => ({ ...prev, [device.ip]: device }));
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/stats');
      setStats(data);
    } catch (error) {
      console.error('Failed to load stats', error);
    }
  }, []);

  useEffect(() => {
    apiClient
      .get('/devices')
      .then(({ data }) => {
        const map = {};
        data.devices.forEach((d) => { map[d.ip] = d; });
        setDevices(map);
      })
      .catch((error) => console.error('Failed to load devices', error));
    refreshStats();
  }, [refreshStats]);

  useEffect(() => {
    function onConnect() { setConnected(true); }
    function onDisconnect() { setConnected(false); }
    function onSnapshot(list) {
      const map = {};
      list.forEach((d) => { map[d.ip] = d; });
      setDevices(map);
    }
    function onScanStart({ total }) {
      setScanState({ scanning: true, percent: 0, total, completed: 0 });
    }
    function onScanProgress({ completed, total, percent }) {
      setScanState({ scanning: true, percent, total, completed });
    }
    function onScanComplete(payload) {
      setScanState((prev) => ({ ...prev, scanning: false, percent: 100 }));
      setStats((prev) => ({ ...prev, ...payload }));
    }
    function onScanError() {
      setScanState((prev) => ({ ...prev, scanning: false }));
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('device:snapshot', onSnapshot);
    socket.on('scan:start', onScanStart);
    socket.on('scan:progress', onScanProgress);
    socket.on('scan:complete', onScanComplete);
    socket.on('scan:error', onScanError);
    socket.on('device:found', upsertDevice);
    socket.on('device:updated', upsertDevice);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('device:snapshot', onSnapshot);
      socket.off('scan:start', onScanStart);
      socket.off('scan:progress', onScanProgress);
      socket.off('scan:complete', onScanComplete);
      socket.off('scan:error', onScanError);
      socket.off('device:found', upsertDevice);
      socket.off('device:updated', upsertDevice);
    };
  }, [upsertDevice]);

  const triggerScan = useCallback(async () => {
    try {
      await apiClient.post('/scan');
    } catch (error) {
      console.error('Failed to trigger scan', error);
    }
  }, []);

  return {
    devices: Object.values(devices),
    connected,
    scanState,
    stats,
    triggerScan,
  };
}
