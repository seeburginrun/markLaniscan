import { logger } from '../logger.js';
import { deviceStore } from '../deviceStore.js';

export function registerSocketHandlers(io) {
  io.on('connection', (socket) => {
    logger.info(`Client connected: ${socket.id}`);

    // Send the newly-connected client the current known device set so its
    // UI isn't empty until the next scan completes.
    socket.emit('device:snapshot', deviceStore.getAll());

    socket.on('disconnect', () => {
      logger.info(`Client disconnected: ${socket.id}`);
    });
  });
}
