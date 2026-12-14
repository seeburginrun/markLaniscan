import { exec } from 'child_process';

// This machine's default gateway: the router's address on the LAN. UniFi gives the
// router's internet (WAN) address, which mustn't end up in the device list.
export function parseDefaultGateway(output) {
  const linux = output.match(/^default via (\d{1,3}(?:\.\d{1,3}){3})/m);
  if (linux) return linux[1];
  const windows = output.match(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d{1,3}(?:\.\d{1,3}){3})/m);
  return windows ? windows[1] : null;
}

export function defaultGateway() {
  const command = process.platform === 'win32' ? 'route print -4 0.0.0.0' : 'ip route show default';
  return new Promise((resolve) => {
    exec(command, { timeout: 3000 }, (error, stdout) => resolve(error ? null : parseDefaultGateway(stdout)));
  });
}
