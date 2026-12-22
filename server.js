
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) =>
  res.json({ ok: true, app: 'STREET RACING' })
);

const rooms = new Map();
const RACE_DURATION = 120000;

const CARS = [
  'nissan-gtr',
  'toyota-supra',
  'lamborghini',
  'ferrari',
  'bmw-m4',
  'mazda-rx7'
];

function makeCode() {
  let c;
  do {
    c = String(1000 + Math.floor(Math.random() * 9000));
  } while (rooms.has(c));
  return c;
}

function publicPlayers(room) {
  return [...room.players.values()].map(p => ({
    id: p.id,
    name: p.name,
    car: p.car,
    level: p.level,
    speed: p.speed,
    distance: p.distance,
    nitro: p.nitro
  }));
}

function finish(code, room) {
  if (room.finished) return;

  room.finished = true;
  room.started = false;

  clearInterval(room.timer);
  clearTimeout(room.endTimer);

  const ranking = publicPlayers(room)
    .sort((a, b) => b.distance - a.distance);

  io.to(code).emit('race:finished', ranking);
}

io.on('connection', socket => {

  socket.on('host:create', (_data, cb) => {
    const code = makeCode();

    rooms.set(code, {
      host: socket.id,
      players: new Map(),
      started: false,
      finished: false,
      timer: null,
      endTimer: null,
      lastTick: Date.now()
    });

    socket.join(code);
    cb?.({ ok: true, code });
  });

  socket.on('player:join', ({ code, name, car }, cb) => {
    const room = rooms.get(String(code));

    if (!room)
      return cb?.({ ok: false, error: 'Ойын бөлмесі табылмады.' });

    if (room.started)
      return cb?.({ ok: false, error: 'Жарыс басталып кетті.' });

    if (room.players.size >= 4)
      return cb?.({ ok: false, error: 'Бұл бөлмеде 4 ойыншы бар.' });

    if (!CARS.includes(car))
      return cb?.({ ok: false, error: 'Көлікті таңда.' });

    const p = {
      id: socket.id,
      name: String(name || 'Ойыншы').trim().slice(0, 18) || 'Ойыншы',
      car,
      level: 0,
      speed: 0,
      distance: 0,
      nitro: false
    };

    room.players.set(socket.id, p);
    socket.join(String(code));

    io.to(room.host).emit('players:update', publicPlayers(room));
    cb?.({ ok: true });
  });

  socket.on('player:level', ({ code, level }) => {
    const room = rooms.get(String(code));
    const p = room?.players.get(socket.id);

    if (!p) return;

    p.level = Math.max(0, Math.min(100, Number(level) || 0));
    p.speed = room.started ? Math.round(p.level * 3.2) : 0;
    p.nitro = room.started && p.level >= 88;
  });

  socket.on('host:start', ({ code }, cb) => {
    const room = rooms.get(String(code));

    if (!room || room.host !== socket.id || !room.players.size)
      return cb?.({ ok: false });

    room.started = true;
    room.finished = false;
    room.lastTick = Date.now();

    for (const p of room.players.values()) {
      p.distance = 0;
      p.level = 0;
      p.speed = 0;
      p.nitro = false;
    }

    io.to(code).emit('race:started', {
      duration: RACE_DURATION / 1000
    });

    io.to(room.host).emit('players:update', publicPlayers(room));

    clearInterval(room.timer);
    clearTimeout(room.endTimer);

    room.timer = setInterval(() => {
      if (!room.started) return;

      const now = Date.now();
      const dt = Math.min(0.3, (now - room.lastTick) / 1000);
      room.lastTick = now;

      for (const p of room.players.values()) {
        const kmh = p.level * 3.2;
        p.speed = Math.round(kmh);
        p.distance += (kmh / 3600) * dt;
      }

      io.to(room.host).emit('players:update', publicPlayers(room));
    }, 100);

    room.endTimer = setTimeout(() => {
      finish(code, room);
    }, RACE_DURATION);

    cb?.({ ok: true });
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      if (room.host === socket.id) {
        clearInterval(room.timer);
        clearTimeout(room.endTimer);
        rooms.delete(code);
        continue;
      }

      if (room.players.delete(socket.id)) {
        io.to(room.host).emit('players:update', publicPlayers(room));
      }
    }
  });
});

const port = process.env.PORT || 3000;

server.listen(port, () =>
  console.log(`STREET RACING server listening on ${port}`)
);
