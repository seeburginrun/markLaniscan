import crypto from 'crypto';

// Optional sign-in: one password (ADMIN_PASSWORD) checked with HTTP Basic
// authentication. The user name is ignored. After TRIES wrong passwords in a
// minute, from anyone, sign-in pauses until the minute is up.
const TRIES = 10;
const WINDOW_MS = 60_000;

function digest(text) {
  return crypto.createHash('sha256').update(text).digest();
}

export function createAuth(password) {
  const wanted = password ? digest(password) : null;
  let failures = [];

  // 'ok', 'wrong' or 'paused' for an Authorization header (or undefined)
  function check(header) {
    if (!wanted) return 'ok';
    const now = Date.now();
    failures = failures.filter((t) => now - t < WINDOW_MS);
    if (failures.length >= TRIES) return 'paused';
    const [scheme, encoded] = String(header || '').split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const given = decoded.slice(decoded.indexOf(':') + 1);
      if (crypto.timingSafeEqual(digest(given), wanted)) return 'ok';
    }
    if (header) failures.push(now); // a browser's first, header-less request isn't a wrong guess
    return 'wrong';
  }

  function middleware(req, res, next) {
    if (req.path === '/api/health') return next(); // Docker's health check
    const result = check(req.headers.authorization);
    if (result === 'ok') return next();
    if (result === 'paused') {
      return res.status(429).json({ status: 'error', message: 'Too many wrong passwords. Wait a minute.' });
    }
    res.set('WWW-Authenticate', 'Basic realm="markLaniscan", charset="UTF-8"');
    return res.status(401).json({ status: 'error', message: 'Sign in first' });
  }

  function socketMiddleware(socket, next) {
    return check(socket.handshake.headers.authorization) === 'ok' ? next() : next(new Error('Sign in first'));
  }

  return { check, middleware, socketMiddleware, enabled: Boolean(wanted) };
}

// Refuses a browser's cross-site POST, so another web page can't start scans
// with the password the browser remembers. Browsers send Origin on POSTs.
export function sameSiteOnly(req, res, next) {
  const origin = req.headers.origin;
  if (req.method !== 'GET' && req.method !== 'HEAD' && origin) {
    let host = null;
    try {
      host = new URL(origin).host;
    } catch {
      host = null;
    }
    if (host !== req.headers.host) {
      return res.status(403).json({ status: 'error', message: 'Cross-site request refused' });
    }
  }
  return next();
}
