const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, app: 'STREET RACING' }));

const rooms = new Map();
function roomCode() {
  let code;
  do { code = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(code));
  return code;
}
io.on('connection', socket => {
  socket.on('host:create', (_data, cb) => {
    const code = roomCode();
    rooms.set(code, { host: socket.id, players: new Map(), started: false });
    socket.join(code);
    cb?.({ ok: true, code });
  });
  socket.on('player:join', ({ code, name, car }, cb) => {
    const room = rooms.get(String(code));
    if (!room) return cb?.({ ok: false, error: 'Бөлме коды табылмады.' });
    if (room.players.size >= 20) return cb?.({ ok: false, error: 'Ойыншылар саны 20-ға жетті.' });
    const player = { id: socket.id, name: String(name || 'Қатысушы').slice(0, 18), car: ['skyline','supra','bmw','rx7'].includes(car) ? car : 'skyline', level: 0, progress: 0 };
    room.players.set(socket.id, player);
    socket.join(String(code));
    io.to(room.host).emit('players:update', [...room.players.values()]);
    cb?.({ ok: true, playerId: socket.id });
  });
  socket.on('player:level', ({ code, level }) => {
    const room = rooms.get(String(code));
    const p = room?.players.get(socket.id);
    if (!p) return;
    p.level = Math.max(0, Math.min(100, Number(level) || 0));
    if (room.started) p.progress = Math.min(100, p.progress + Math.max(0, p.level - 8) * 0.0018);
    io.to(room.host).emit('players:update', [...room.players.values()]);
    if (p.progress >= 100 && !room.finished) {
      room.finished = true;
      io.to(room.host).emit('race:winner', p);
    }
  });
  socket.on('host:start', ({ code }, cb) => {
    const room = rooms.get(String(code));
    if (!room || room.host !== socket.id) return cb?.({ ok:false });
    room.started = true; room.finished = false;
    for (const p of room.players.values()) { p.progress = 0; p.level = 0; }
    io.to(code).emit('race:started');
    io.to(room.host).emit('players:update', [...room.players.values()]);
    cb?.({ok:true});
  });
  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      if (room.host === socket.id) { rooms.delete(code); continue; }
      if (room.players.delete(socket.id)) io.to(room.host).emit('players:update', [...room.players.values()]);
    }
  });
});
const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`STREET RACING server listening on ${port}`));
