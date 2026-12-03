import { io } from 'socket.io-client';
export const URL = (import.meta.env.VITE_BACKEND_URL?.trim() || window.location.origin).replace(/\/$/, '');
export const socket = io(URL, { autoConnect: true, reconnection: true, reconnectionDelay: 500, reconnectionDelayMax: 4000, timeout: 10000, transports: ['websocket', 'polling'] });
