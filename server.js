const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// マッチメイキング
let waitingPlayer = null;
const rooms = new Map(); // roomId -> { players: [id1, id2], started: bool }

// ガベージライン数の対応表
const GARBAGE_TABLE = { 1: 0, 2: 1, 3: 2, 4: 4 };

io.on('connection', (socket) => {
  console.log(`接続: ${socket.id}`);

  socket.on('find_match', () => {
    if (waitingPlayer && waitingPlayer.id !== socket.id) {
      // マッチング成立
      const roomId = `room_${Date.now()}`;
      const p1 = waitingPlayer;
      const p2 = socket;
      waitingPlayer = null;

      rooms.set(roomId, { players: [p1.id, p2.id], started: false });

      p1.join(roomId);
      p2.join(roomId);
      p1.data.roomId = roomId;
      p2.data.roomId = roomId;
      p1.data.playerNum = 1;
      p2.data.playerNum = 2;

      io.to(roomId).emit('match_found', { roomId });
      p1.emit('assign_player', { playerNum: 1 });
      p2.emit('assign_player', { playerNum: 2 });

      // カウントダウン後スタート
      let count = 3;
      io.to(roomId).emit('countdown', { count });
      const timer = setInterval(() => {
        count--;
        if (count > 0) {
          io.to(roomId).emit('countdown', { count });
        } else {
          clearInterval(timer);
          rooms.get(roomId).started = true;
          io.to(roomId).emit('game_start');
        }
      }, 1000);

    } else {
      waitingPlayer = socket;
      socket.emit('waiting');
    }
  });

  // ボード状態を相手に中継
  socket.on('board_update', (data) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    socket.to(roomId).emit('opponent_board', data);
  });

  // ライン消去 → ガベージ送信
  socket.on('lines_cleared', ({ count }) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const garbage = GARBAGE_TABLE[count] || 0;
    if (garbage > 0) {
      socket.to(roomId).emit('add_garbage', { lines: garbage });
    }
  });

  // ゲームオーバー通知
  socket.on('game_over', () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    socket.to(roomId).emit('opponent_game_over');
    socket.emit('you_lose');
    rooms.delete(roomId);
  });

  socket.on('disconnect', () => {
    console.log(`切断: ${socket.id}`);
    if (waitingPlayer && waitingPlayer.id === socket.id) {
      waitingPlayer = null;
    }
    const roomId = socket.data.roomId;
    if (roomId) {
      socket.to(roomId).emit('opponent_disconnected');
      rooms.delete(roomId);
    }
  });
});

const PORT = 3000;
server.listen(PORT, () => {
  console.log(`サーバー起動: http://localhost:${PORT}`);
});
