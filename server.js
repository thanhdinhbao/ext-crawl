// server.js
const WebSocket = require('ws');

// Lắng nghe ws://localhost:3000
const wss = new WebSocket.Server({ port: 3000 }, () => {
  console.log('WS server listening on ws://localhost:3000');
});

wss.on('connection', (ws) => {
  console.log('client connected');

  ws.on('message', (msg) => {
    console.log('from client:', msg.toString());
  });

  // Gửi 1 job thử sau 2s
  setTimeout(() => {
    const job = { type: 'search', q: 'thành gà tre vlog', id: 'job-' + Date.now() };
    ws.send(JSON.stringify(job));
    console.log('sent job', job);
  }, 2000);
});
