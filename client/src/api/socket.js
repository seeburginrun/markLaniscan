import { io } from 'socket.io-client';

export const socket = io(import.meta.env.VITE_SOCKET_URL || '/', {
  autoConnect: true,
  // polling first (the default): its requests carry the sign-in, then it upgrades to a WebSocket
});
