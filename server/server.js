import express from 'express';
import { randomUUID } from 'node:crypto';
import { applyCoopMove, snapshot } from './coop.js';
import { createEmptyBoard } from '../client/src/utils/gameLogic.js';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { getUser, upsertUser, updateHighScore, addVersusWin, logGameOver, getLeaderboards, upsertRoom, getRoom, deleteOldRooms, deleteRoom } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const origins = (process.env.CLIENT_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
const corsOptions = { origin: origins.length ? origins : true };
app.use(cors(corsOptions));
app.use(express.json());

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    ...corsOptions,
    methods: ['GET', 'POST']
  },
  connectionStateRecovery: { maxDisconnectionDuration: 60000, skipMiddlewares: false }
});

app.use(express.static(path.join(__dirname, '../public-path')));

app.get('/api/user/:uid', (req, res) => {
  try {
    const user = getUser(req.params.uid);
    res.json({ solo_high_score: user?.solo_high_score || 0, coop_high_score: user?.coop_high_score || 0, versus_wins: user?.versus_wins || 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/leaderboard', (req, res) => {
  try {
    const data = getLeaderboards();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve frontend for all other routes
app.use((req, res, next) => {
  res.sendFile(path.join(__dirname, '../public-path/index.html'));
});

const SHAPES = [
  { matrix: [[1]], colorId: 1 },
  { matrix: [[1, 1], [1, 1]], colorId: 2 },
  { matrix: [[1, 1, 1]], colorId: 3 },
  { matrix: [[1], [1], [1]], colorId: 4 },
  { matrix: [[1, 1, 1, 1]], colorId: 5 },
  { matrix: [[1], [1], [1], [1]], colorId: 6 },
  { matrix: [[1, 0], [1, 0], [1, 1]], colorId: 7 },
  { matrix: [[0, 1], [0, 1], [1, 1]], colorId: 8 },
  { matrix: [[1, 1, 1], [0, 1, 0]], colorId: 9 },
  { matrix: [[1, 0], [0, 1]], colorId: 10 },
  { matrix: [[0, 1], [1, 0]], colorId: 11 },
  { matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], colorId: 12 },
  { matrix: [[0, 0, 1], [0, 1, 0], [1, 0, 0]], colorId: 13 },
  { matrix: [[1, 1, 1], [1, 1, 1]], colorId: 14 },
  { matrix: [[1, 1], [1, 1], [1, 1]], colorId: 15 },
  { matrix: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], colorId: 16 },
  { matrix: [[1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1]], colorId: 17 },
  { matrix: [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]], colorId: 18 }
];

const getRandomShapes = (count = 3) => {
  return Array.from({ length: count }, () => {
    return SHAPES[Math.floor(Math.random() * SHAPES.length)];
  });
};

const rooms = Object.create(null); // Structure: { [roomId]: { mode, players: {} } }

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  socket.on('init_user', ({ uid, nickname }) => {
    try {
      if (typeof uid !== 'string' || uid.length > 100 || typeof nickname !== 'string' || nickname.length > 15) return;
      upsertUser(uid, 'not collected', nickname);
    } catch (e) {
      console.error('Error init_user:', e);
    }
  });

  socket.on('submit_score', ({ uid, mode, score }) => {
    try {
      if (mode === 'versus') {
        addVersusWin(uid);
      } else {
        updateHighScore(uid, mode, score);
      }
    } catch (e) {
      console.error('Error submit_score:', e);
    }
  });

  socket.on('create_room', (data) => {
    const mode = data?.mode || data || 'versus';
    if (!['coop','versus'].includes(mode)) return socket.emit('error', 'Chế độ không hợp lệ');
    const creatorName = data?.creatorName || '';
    let roomId;
    do { roomId = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (roomId.length !== 4 || rooms[roomId] || getRoom(roomId));
    const sharedShapes = mode === 'coop' ? getRandomShapes(3) : null;
    rooms[roomId] = {
      mode: mode,
      creatorName: creatorName,
      sharedScore: 0,
      sharedBoard: createEmptyBoard(),
      revision: randomUUID(),
      sharedShapes: sharedShapes,
      players: {
        [socket.id]: { score: 0, board: null, ready: false }
      }
    };
    try {
      upsertRoom(roomId, rooms[roomId].mode, 0, null, sharedShapes);
    } catch (e) {
      console.error('Error saving room on create:', e);
    }
    socket.join(roomId);
    socket.emit('room_created', { roomId, mode: rooms[roomId].mode, creatorName: rooms[roomId].creatorName });
    console.log(`Room created: ${roomId} (Mode: ${rooms[roomId].mode}) by ${socket.id}`);

    // Auto delete room if no one else joins within 100s
    setTimeout(() => {
      const room = rooms[roomId];
      if (room && !room.started && Object.keys(room.players).length <= 1) {
        delete rooms[roomId];
        deleteRoom(roomId);
        console.log(`Room ${roomId} automatically deleted after 100s of inactivity`);
      }
    }, 100000); // 100s timeout
  });

  socket.on('join_room', (roomId) => {
    if (typeof roomId !== 'string' || !/^[A-Z0-9]{4}$/i.test(roomId)) return;
    roomId = roomId.toUpperCase();
    if (!rooms[roomId]) {
      // Try to load from database
      const dbRoom = getRoom(roomId);
      if (dbRoom) {
        rooms[roomId] = {
          mode: dbRoom.mode,
          sharedScore: dbRoom.sharedScore || 0,
          sharedBoard: dbRoom.sharedBoard || createEmptyBoard(),
          revision: randomUUID(),
          sharedShapes: dbRoom.sharedShapes,
          players: {}
        };
        console.log(`Revived room ${roomId} from database.`);
      } else {
        socket.emit('error', 'Không tìm thấy phòng!');
        return;
      }
    }

    if (rooms[roomId].players[socket.id]) return;
    const playersInRoom = Object.keys(rooms[roomId].players);
    // Versus limited to 2, Co-op unlimited
    if (rooms[roomId].mode === 'versus' && playersInRoom.length >= 2) {
      socket.emit('error', 'Phòng đã đầy!');
      return;
    }

    rooms[roomId].players[socket.id] = { score: 0, board: null, ready: false };
    socket.join(roomId);
    socket.emit('room_joined', { roomId, mode: rooms[roomId].mode, creatorName: rooms[roomId].creatorName });

    const alreadyStarted = rooms[roomId].started;
    if (Object.keys(rooms[roomId].players).length >= 2) rooms[roomId].started = true;
    // Notify others in room
    socket.to(roomId).emit('opponent_joined', socket.id);
    console.log(`${socket.id} joined room: ${roomId}`);
    
    if (rooms[roomId].mode === 'versus' && Object.keys(rooms[roomId].players).length === 2) {
      io.to(roomId).emit('game_start', { roomId, mode: rooms[roomId].mode });
    } else if (rooms[roomId].mode === 'coop') {
      if (playersInRoom.length === 1 && !alreadyStarted) {
        // First joiner (2nd player overall): start game for everyone
        io.to(roomId).emit('game_start', { roomId, mode: 'coop' });
      } else {
        // 3rd, 4th players: just start game for themselves
        socket.emit('game_start', { roomId, mode: 'coop' });
        // Send current state
        socket.emit('coop_init_state', snapshot(roomId, rooms[roomId]));
      }
    }
  });

  socket.on('update_state', (data) => {
    const { roomId, score, board } = data || {};
    if (!Number.isSafeInteger(score) || score < 0 || !Array.isArray(board) || board.length !== 8 || board.some(row => !Array.isArray(row) || row.length !== 8 || row.some(cell => !Number.isInteger(cell) || cell < 0 || cell > 18))) return;
    if (rooms[roomId]?.mode === 'versus' && rooms[roomId].players[socket.id]) {
      rooms[roomId].players[socket.id] = { score, board };
      // Broadcast to opponent
      socket.to(roomId).emit('opponent_update', { score, board });
    }
  });

  const member = roomId => typeof roomId === 'string' && rooms[roomId]?.players[socket.id] ? rooms[roomId] : null;
  socket.on('coop_place_block', (data, ack) => {
    const roomId = data?.roomId;
    const room = member(roomId);
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!room || room.mode !== 'coop' || room.restarting) return reply({ ok: false });
    const next = applyCoopMove(room, data);
    if (!next) { socket.emit('coop_init_state', snapshot(roomId, room)); return reply({ ok: false }); }
    try { upsertRoom(roomId, room.mode, next.sharedScore, next.sharedBoard, next.sharedShapes); }
    catch (err) { console.error('Co-op persistence failed:', err); return reply({ ok: false }); }
    Object.assign(room, next, { revision: randomUUID() });
    io.to(roomId).emit('coop_board_update', snapshot(roomId, room));
    reply({ ok: true });
  });

  socket.on('coop_drag_move', data => {
    const room = member(data?.roomId);
    if (!room || room.mode !== 'coop' || data.revision !== room.revision) return;
    const shape = room.sharedShapes?.[data.shapeIndex];
    if (!shape || !Array.isArray(data.matrix) || data.matrix.length > 8 || data.matrix.some(row => !Array.isArray(row) || row.length > 8)) return;
    const row = data.previewRow, col = data.previewCol;
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || row >= 8 || col >= 8) { socket.to(data.roomId).emit('coop_drag_stream_end'); return; }
    socket.to(data.roomId).volatile.emit('coop_drag_stream', { roomId: data.roomId, revision: room.revision, matrix: data.matrix, colorId: shape.colorId, previewRow: row, previewCol: col });
  });
  socket.on('coop_drag_end', roomId => { if (member(roomId)?.mode === 'coop') socket.to(roomId).emit('coop_drag_stream_end'); });
  socket.on('coop_request_init', roomId => { const room = member(roomId); if (room?.mode === 'coop') socket.emit('coop_init_state', snapshot(roomId, room)); });
  socket.on('coop_request_restart', roomId => {
    const room = member(roomId);
    if (room?.mode !== 'coop' || room.restarting) return;
    room.restarting = true;
    io.to(roomId).emit('coop_restarting_soon');
    setTimeout(() => {
      if (rooms[roomId] !== room) return;
      const next = { sharedBoard: createEmptyBoard(), sharedScore: 0, sharedShapes: getRandomShapes(3), revision: randomUUID() };
      try { upsertRoom(roomId, room.mode, 0, next.sharedBoard, next.sharedShapes); Object.assign(room, next); }
      catch (err) { console.error('Restart persistence failed:', err); }
      room.restarting = false;
      io.to(roomId).emit('coop_init_state', snapshot(roomId, room));
    }, 3000);
  });
  socket.on('versus_request_restart', roomId => {
    const room = member(roomId);
    if (room?.mode !== 'versus' || room.restarting) return;
    room.restarting = true;
    io.to(roomId).emit('versus_restarting_soon');
    setTimeout(() => { if (rooms[roomId] === room) { room.restarting = false; io.to(roomId).emit('versus_restart_now'); } }, 3000);
  });
  const leave = roomId => {
    const room = member(roomId);
    if (!room) return;
    delete room.players[socket.id];
    socket.leave(roomId);
    io.to(roomId).emit('opponent_left', socket.id);
    if (!Object.keys(room.players).length) delete rooms[roomId];
  };
  socket.on('leave_room', leave);

  socket.on('game_over', (roomId) => {
    if (member(roomId)) socket.to(roomId).emit('opponent_game_over', socket.id);
  });

  socket.on('log_game_over', ({ uid, mode, score }) => {
    try {
      if (uid) {
        logGameOver(uid, mode, score);
      }
    } catch (e) {
      console.error('Error in log_game_over:', e);
    }
  });

  socket.on('disconnect', () => {
    setTimeout(() => {
      if (io.sockets.sockets.has(socket.id)) return;
      for (const roomId of Object.keys(rooms)) leave(roomId);
    }, 65000);
  });
});

const PORT = process.env.PORT || 3001;

// Cleanup old rooms
deleteOldRooms(30);

httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
