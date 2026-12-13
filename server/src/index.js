import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { Server } from 'socket.io';
import { config } from './config.js';
import { logger } from './logger.js';
import { createAuth, sameSiteOnly } from './auth.js';
import { createApiRouter } from './routes/api.js';
import { registerSocketHandlers } from './sockets/socket.js';
import { deviceStore } from './deviceStore.js';
import { runScan } from './scanner/scan.js';

if (config.dataDir) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  try {
    if (deviceStore.load(config.dataDir)) logger.info(`Loaded ${deviceStore.getAll().length} devices from ${config.dataDir}`);
  } catch (error) {
    // A damaged file mustn't stop startup: keep it for a look, start empty
    fs.renameSync(deviceStore.file, `${deviceStore.file}.bad`);
    logger.error(`Couldn't read devices.json (${error.message}): moved it to devices.json.bad and started empty`);
  }
}

const auth = createAuth(config.adminPassword);
const app = express();
app.disable('x-powered-by');
// CORS only for development, when the Vite dev server runs on another port
if (config.corsOrigin) app.use(cors({ origin: config.corsOrigin }));
app.use(auth.middleware);
app.use(sameSiteOnly);
app.use(express.json());

const server = http.createServer(app);
// As PID 1 in a container, Node ignores SIGTERM unless told: stop at once instead of being killed
process.on('SIGTERM', () => process.exit(0));
const io = new Server(server, config.corsOrigin ? { cors: { origin: config.corsOrigin } } : {});
io.use(auth.socketMiddleware);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: config.version });
});

app.use('/api', createApiRouter(io));

// The built dashboard (client/dist), when it's there: in the container, or
// after `npm run build`. In development, Vite serves it instead.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api\/|\/socket\.io\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Basic error handling middleware
app.use((err, req, res, next) => {
  logger.error('Unhandled request error', err);
  res.status(500).json({ status: 'error', message: 'Internal server error' });
});

registerSocketHandlers(io);

server.listen(config.port, () => {
  logger.info(`markLaniscan ${config.version} listening on port ${config.port}`);
  logger.info(`Scan range configured as ${config.scanRange}`);
  logger.info(auth.enabled ? 'Sign-in is on' : 'Sign-in is off: set ADMIN_PASSWORD to turn it on');
  logger.info(
    config.unifi.enabled
      ? `UniFi integration enabled (${config.unifi.host})`
      : 'UniFi integration disabled'
  );
  if (config.scanIntervalMinutes > 0) {
    logger.info(`Scanning every ${config.scanIntervalMinutes} minutes`);
    const scan = () => runScan(io).catch((error) => logger.error('Unhandled scan error', error));
    setTimeout(scan, 5000);
    setInterval(scan, config.scanIntervalMinutes * 60_000);
  }
});
