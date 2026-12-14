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

// The reply time in ms from ping's output ("time=1.23 ms", Windows' "time<1ms"), or null
export function parseReplyTime(output) {
  const text = output.toLowerCase();
  if (!text.includes('ttl=') && !text.includes('ttl ')) return null;
  const m = text.match(/time([=<])\s*([\d.]+)\s*ms/);
  if (!m) return 0.5; // answered, but no time printed
  return m[1] === '<' ? Number(m[2]) / 2 : Number(m[2]);
}

// Pings once: the reply time in ms, or null when there's no answer.
export function pingTime(ipAddress, timeoutMs = 800) {
  return new Promise((resolve) => {
    exec(buildCommand(ipAddress, timeoutMs), { timeout: timeoutMs + 1000 }, (error, stdout) => {
      resolve(error || !stdout ? null : parseReplyTime(stdout));
    });
  });
}

export async function pingHost(ipAddress, timeoutMs = 800) {
  return (await pingTime(ipAddress, timeoutMs)) !== null;
}
