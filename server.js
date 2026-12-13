const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;
app.use(express.static("public"));

const rooms = new Map();
const MAX_PLAYERS = 4;
const PLANETS = ["mars", "moon", "europa", "titan"];

function makeCode() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function roomSummary(room) {
  return {
    code: room.code,
    planet: room.planet,
    collected: [...room.collected],
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, role: p.role, x: p.x, z: p.z, rotation: p.rotation
    }))
  };
}
function emitRoom(room) {
  io.to(room.code).emit("room-state", roomSummary(room));
}
io.on("connection", socket => {
  socket.on("create-room", ({ name, role }) => {
    let code;
    do { code = makeCode(); } while (rooms.has(code));
    const room = { code, planet: "mars", collected: new Set(), players: new Map() };
    rooms.set(code, room);
    joinRoom(socket, room, name, role);
  });

  socket.on("join-room", ({ code, name, role }) => {
    const room = rooms.get(String(code || "").trim().toUpperCase());
    if (!room) return socket.emit("notice", "رمز الغرفة غير صحيح.");
    if (room.players.size >= MAX_PLAYERS) return socket.emit("notice", "الغرفة ممتلئة؛ الحد الأقصى 4 لاعبين.");
    joinRoom(socket, room, name, role);
  });

  function joinRoom(socket, room, name, role) {
    if (socket.data.room) leaveRoom(socket);
    const player = {
      id: socket.id,
      name: String(name || "مستكشف").slice(0, 18),
      role: ["قائد المهمة", "العالم", "المهندس", "المستكشف"].includes(role) ? role : "المستكشف",
      x: (Math.random() - .5) * 5, z: 5 + Math.random() * 5, rotation: 0
    };
    room.players.set(socket.id, player);
    socket.data.room = room.code;
    socket.join(room.code);
    socket.emit("joined", roomSummary(room));
    io.to(room.code).emit("system-message", `${player.name} انضم إلى البعثة.`);
    emitRoom(room);
  }

  socket.on("move", data => {
    const room = rooms.get(socket.data.room);
    const player = room && room.players.get(socket.id);
    if (!player || !data) return;
    player.x = Math.max(-95, Math.min(95, Number(data.x) || 0));
    player.z = Math.max(-95, Math.min(95, Number(data.z) || 0));
    player.rotation = Number(data.rotation) || 0;
    socket.to(room.code).emit("player-moved", {
      id: socket.id, x: player.x, z: player.z, rotation: player.rotation
    });
  });

  socket.on("collect-sample", index => {
    const room = rooms.get(socket.data.room);
    if (!room || !Number.isInteger(index) || index < 0 || index > 4) return;
    if (room.collected.has(index)) return;
    room.collected.add(index);
    io.to(room.code).emit("sample-collected", { index, count: room.collected.size });
    if (room.collected.size === 5) {
      io.to(room.code).emit("system-message", "🎉 أحسنتم! أكمل الفريق جمع العينات الخمس.");
    }
  });

  socket.on("change-planet", planet => {
    const room = rooms.get(socket.data.room);
    if (!room || !PLANETS.includes(planet)) return;
    room.planet = planet;
    room.collected.clear();
    io.to(room.code).emit("planet-changed", { planet, collected: [] });
    io.to(room.code).emit("system-message", "بدأ الفريق استكشاف وجهة جديدة.");
  });

  socket.on("chat", message => {
    const room = rooms.get(socket.data.room);
    const player = room && room.players.get(socket.id);
    if (!player) return;
    const clean = String(message || "").trim().slice(0, 180);
    if (clean) io.to(room.code).emit("chat", { name: player.name, message: clean });
  });

  socket.on("disconnect", () => leaveRoom(socket));

  function leaveRoom(socket) {
    const code = socket.data.room;
    if (!code) return;
    const room = rooms.get(code);
    if (room) {
      const player = room.players.get(socket.id);
      room.players.delete(socket.id);
      socket.to(code).emit("system-message", `${player ? player.name : "لاعب"} غادر البعثة.`);
      if (room.players.size === 0) rooms.delete(code);
      else emitRoom(room);
    }
    socket.leave(code);
    delete socket.data.room;
  }
});
server.listen(PORT, () => console.log(`Beyond the Galaxy running on port ${PORT}`));
