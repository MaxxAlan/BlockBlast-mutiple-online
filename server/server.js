import express from 'express';
import { randomUUID } from 'node:crypto';
import { createVersusState, applyVersusMove } from './versusMove.js';
import { validVersusState } from './versus.js';
import { applyCoopMove, snapshot } from './coop.js';
import { createEmptyBoard } from '../client/src/utils/gameLogic.js';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { getUser, upsertUser, updateHighScore, addVersusWin, getLeaderboards, sweep } from './db.js';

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

app.get('/', (_req, res) => res.json({ service: 'BlockBlast multiplayer', storage: 'memory-only' }));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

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

// The frontend is served separately by Firebase Hosting or Vite in development.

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

const rooms = Object.create(null); // Ephemeral rooms; only one backend instance.
const MAX_ROOMS = 128;
const MAX_COOP_PLAYERS = 8;
setInterval(sweep, 60000).unref();

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  socket.on('init_user', ({ uid, nickname } = {}) => {
    try {
      if (typeof uid !== 'string' || uid.length > 100 || typeof nickname !== 'string' || nickname.length > 15) return;
      if (socket.data.uid && socket.data.uid !== uid) return;
      if (upsertUser(uid, nickname)) socket.data.uid = uid;
    } catch (e) {
      console.error('Error init_user:', e);
    }
  });

  socket.on('submit_score', ({ uid, mode, score } = {}) => {
    try {
      if (!uid || uid !== socket.data.uid) return;
      if (mode === 'solo') updateHighScore(uid, mode, score);
      if (mode === 'coop') {
        const room = Object.values(rooms).find(r => r.mode === 'coop' && r.players[socket.id]);
        if (room) updateHighScore(uid, 'coop', room.sharedScore);
      }
      // Versus wins are recorded from the opponent's game_over event below.
    } catch (e) {
      console.error('Error submit_score:', e);
    }
  });

  socket.on('create_room', (data) => {
    const mode = data?.mode || data || 'versus';
    if (!['coop','versus'].includes(mode)) return socket.emit('error', 'Chế độ không hợp lệ');
    if (Object.values(rooms).some(r => r.players[socket.id])) return socket.emit('error', 'Hãy rời phòng hiện tại trước.');
    if (Object.keys(rooms).length >= MAX_ROOMS) return socket.emit('error', 'Máy chủ đang đầy.');
    const creatorName = typeof data?.creatorName === 'string' ? data.creatorName.slice(0,15) : '';
    let roomId;
    do { roomId = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (roomId.length !== 4 || rooms[roomId]);
    const sharedShapes = mode === 'coop' ? getRandomShapes(3) : null;
    rooms[roomId] = {
      mode: mode,
      creatorName: creatorName,
      sharedScore: 0, sharedCombo: 0,
      sharedBoard: createEmptyBoard(),
      revision: randomUUID(),
      sharedShapes: sharedShapes,
      players: {
        [socket.id]: { score: 0, board: null, ready: false }
      }
    };

    socket.join(roomId);
    socket.emit('room_created', { roomId, mode: rooms[roomId].mode, creatorName: rooms[roomId].creatorName });
    console.log(`Room created: ${roomId} (Mode: ${rooms[roomId].mode}) by ${socket.id}`);

    // Auto delete room if no one else joins within 100s
    const createdRoom = rooms[roomId];
    setTimeout(() => {
      const room = rooms[roomId];
      if (room === createdRoom && !room.started && Object.keys(room.players).length <= 1) {
        io.to(roomId).emit('error', 'Phòng chờ đã hết hạn.');
        io.in(roomId).socketsLeave(roomId);
        delete rooms[roomId];
        console.log(`Room ${roomId} automatically deleted after 100s of inactivity`);
      }
    }, 100000); // 100s timeout
  });

  socket.on('join_room', (roomId) => {
    if (typeof roomId !== 'string' || !/^[A-Z0-9]{4}$/i.test(roomId)) return;
    roomId = roomId.toUpperCase();
    if (!rooms[roomId]) return socket.emit('error', 'Không tìm thấy phòng hoặc phiên đã hết hạn.');
    if (Object.entries(rooms).some(([id,r]) => id !== roomId && r.players[socket.id])) return socket.emit('error', 'Hãy rời phòng hiện tại trước.');

    if (rooms[roomId].players[socket.id]) return;
    const playersInRoom = Object.keys(rooms[roomId].players);
    if (rooms[roomId].mode === 'coop' && playersInRoom.length >= MAX_COOP_PLAYERS) return socket.emit('error', 'Phòng đã đầy!');
    // Versus limited to 2, Co-op limited to 8.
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
    const room = member(roomId);
    if (room?.mode === 'versus' && !room.authoritative && !room.restarting && !room.versusFinished && validVersusState(room.players[socket.id], score, board)) {
      Object.assign(room.players[socket.id], { score, board });
      // Broadcast to opponent
      socket.to(roomId).emit('opponent_update', { score, board });
    }
  });

  const member = roomId => typeof roomId === 'string' && rooms[roomId]?.players[socket.id] ? rooms[roomId] : null;
  // Opt-in protocol until all clients migrate; both players must opt in.
  socket.on('versus_authoritative_ready', (roomId) => {
    const room = member(roomId);
    if (room?.mode !== 'versus' || !room.started || room.restarting || room.versusFinished) return;
    if (room.authoritative) { socket.emit('versus_state', room.players[socket.id].state); return; }
    room.players[socket.id].authoritativeReady = true;
    const ids = Object.keys(room.players);
    if (ids.length !== 2 || !ids.every(id => room.players[id].authoritativeReady)) return;
    room.authoritative = true;
    for (const id of ids) {
      room.players[id].state = createVersusState();
      io.to(id).emit('versus_state', room.players[id].state);
    }
  });
  socket.on('versus_place_block', (data, ack) => {
    const room = member(data?.roomId);
    const reply = typeof ack === 'function' ? ack : () => {};
    if (room?.mode !== 'versus' || !room.authoritative || room.restarting || room.versusFinished) return reply({ok:false});
    const player = room.players[socket.id];
    const next = applyVersusMove(player.state, data);
    if (!next) return reply({ok:false,state:player.state});
    player.state = next;
    socket.emit('versus_state', next);
    socket.to(data.roomId).emit('opponent_update', {board:next.board,score:next.score});
    if (next.gameOver) {
      room.versusFinished = true;
      for (const id of Object.keys(room.players)) {
        if (id !== socket.id) { const uid = io.sockets.sockets.get(id)?.data.uid; if (uid) addVersusWin(uid); }
      }
      socket.to(data.roomId).emit('opponent_game_over', socket.id);
    }
    reply({ok:true,state:next});
  });
  socket.on('coop_place_block', (data, ack) => {
    const roomId = data?.roomId;
    const room = member(roomId);
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!room || room.mode !== 'coop' || room.restarting) return reply({ ok: false });
    const next = applyCoopMove(room, data);
    if (!next) { socket.emit('coop_init_state', snapshot(roomId, room)); return reply({ ok: false }); }

    Object.assign(room, next, { revision: randomUUID() });
    for (const id of Object.keys(room.players)) { const uid = io.sockets.sockets.get(id)?.data.uid; if (uid) updateHighScore(uid, 'coop', room.sharedScore); }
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
      const next = { sharedBoard: createEmptyBoard(), sharedScore: 0, sharedCombo: 0, sharedShapes: getRandomShapes(3), revision: randomUUID() };
      Object.assign(room, next);
      room.restarting = false;
      io.to(roomId).emit('coop_init_state', snapshot(roomId, room));
    }, 3000);
  });
  socket.on('versus_request_restart', roomId => {
    const room = member(roomId);
    if (room?.mode !== 'versus' || room.restarting) return;
    room.restarting = true;
    io.to(roomId).emit('versus_restarting_soon');
    setTimeout(() => { if (rooms[roomId] === room) { room.restarting = false; room.versusFinished = false; for (const player of Object.values(room.players)) Object.assign(player, { score: 0, board: null }); io.to(roomId).emit('versus_restart_now'); if (room.authoritative) for (const [id, player] of Object.entries(room.players)) { player.state = createVersusState(); io.to(id).emit('versus_state', player.state); } } }, 3000);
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

  socket.on('game_over', roomId => {
    const room = member(roomId);
    if (room?.mode !== 'versus' || room.authoritative || room.restarting || room.versusFinished || Object.keys(room.players).length !== 2) return;
    room.versusFinished = true;
    for (const id of Object.keys(room.players)) {
      if (id !== socket.id) { const uid = io.sockets.sockets.get(id)?.data.uid; if (uid) addVersusWin(uid); }
    }
    socket.to(roomId).emit('opponent_game_over', socket.id);
  });
  // No match history is recorded.
  socket.on('log_game_over', () => {});
  
  socket.on('disconnect', () => {
    setTimeout(() => {
      if (io.sockets.sockets.has(socket.id)) return;
      for (const roomId of Object.keys(rooms)) leave(roomId);
    }, 65000);
  });
});

const PORT = process.env.PORT || 3001;

httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
