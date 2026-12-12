import dns from 'dns/promises';

// Best-effort reverse DNS lookup with a timeout so a single unresponsive
// resolver can't stall the whole scan.
export async function reverseLookup(ipAddress, timeoutMs = 1500) {
  try {
    const hosts = await Promise.race([
      dns.reverse(ipAddress),
      new Promise((_, reject) => setTimeout(() => reject(new Error('dns timeout')), timeoutMs)),
    ]);
    return hosts?.[0] || null;
  } catch {
    return null;
  }
}
