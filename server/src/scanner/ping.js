import { exec } from 'child_process';

// ICMP ping via the OS `ping` binary. Cross-platform, requires no elevated
// privileges (unlike raw ICMP sockets).
function buildCommand(ipAddress, timeoutMs) {
  if (process.platform === 'win32') {
    const timeout = Math.max(timeoutMs, 100);
    return `ping -n 1 -w ${timeout} ${ipAddress}`;
  }
  const timeoutSec = Math.max(Math.ceil(timeoutMs / 1000), 1);
  return `ping -c 1 -W ${timeoutSec} ${ipAddress}`;
}

export function pingHost(ipAddress, timeoutMs = 800) {
  return new Promise((resolve) => {
    const command = buildCommand(ipAddress, timeoutMs);
    exec(command, { timeout: timeoutMs + 1000 }, (error, stdout) => {
      if (error || !stdout) {
        resolve(false);
        return;
      }
      const output = stdout.toLowerCase();
      resolve(output.includes('ttl=') || output.includes('ttl '));
    });
  });
}
