// Most Voted: local game server. No dependencies. Run with: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const FILE = path.join(__dirname, 'data.json');
const IDS = ['dittu', 'turtle', 'saru', 'ally', 'jainab', 'ali'];
const TOTAL_Q = 40; // must match the number of questions in index.html

// game.forced = questions the host revealed before everyone voted.
// A question is revealed when all 6 have voted OR the host forced it.
let db = { pin: null, game: { epoch: 0, forced: [] }, votes: {} };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) {}
if (!db.game || !Array.isArray(db.game.forced)) db.game = { epoch: 0, forced: [], ...(db.game && db.game.epoch ? { epoch: db.game.epoch } : {}) };
if (process.env.HOST_PIN) db.pin = String(process.env.HOST_PIN);
if (!db.pin) db.pin = String(Math.floor(1000 + Math.random() * 9000));

function save() { fs.writeFileSync(FILE, JSON.stringify(db)); }
function publicState() { return JSON.stringify({ game: db.game, votes: db.votes }); }
function votesIn(q) { return IDS.filter(id => db.votes[q + '_' + id]).length; }
function isRevealed(q) { return db.game.forced.includes(q) || votesIn(q) === IDS.length; }

const clients = new Set();
function push() {
  const msg = 'data: ' + publicState() + '\n\n';
  clients.forEach(r => r.write(msg));
}
setInterval(() => clients.forEach(r => r.write(': keepalive\n\n')), 25000);

function body(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 10000) { req.destroy(); reject(new Error('big')); } });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch (e) { reject(e); } });
  });
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj || {}));
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  try {
    if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    if (req.method === 'GET' && url === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(publicState());
    }
    if (req.method === 'GET' && url === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      if (res.flushHeaders) res.flushHeaders();
      res.write(': ' + ' '.repeat(2048) + '\n\n');
      res.write('data: ' + publicState() + '\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && url === '/api/vote') {
      const b = await body(req);
      const q = Number(b.q);
      if (!IDS.includes(b.voter) || !IDS.includes(b.choice)) return send(res, 400);
      if (!Number.isInteger(q) || q < 0 || q >= TOTAL_Q) return send(res, 400);
      if (isRevealed(q)) return send(res, 409);
      db.votes[q + '_' + b.voter] = { q, voter: b.voter, choice: b.choice };
      save(); push();
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/host') {
      const b = await body(req);
      if (String(b.pin) !== db.pin) return send(res, 403);
      if (b.action === 'check') return send(res, 200, { ok: true });
      if (b.action === 'reveal') {
        const q = Number(b.q);
        if (!Number.isInteger(q) || q < 0 || q >= TOTAL_Q) return send(res, 400);
        if (!db.game.forced.includes(q)) db.game.forced.push(q);
      } else if (b.action === 'restart') {
        db.votes = {};
        db.game = { epoch: (db.game.epoch || 0) + 1, forced: [] };
      } else return send(res, 400);
      save(); push();
      return send(res, 200, { ok: true });
    }
    send(res, 404);
  } catch (e) { send(res, 400); }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\nMost Voted is running.\n');
  console.log('  On this computer:  http://localhost:' + PORT);
  Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal)
    .forEach(i => console.log('  On your Wi-Fi:     http://' + i.address + ':' + PORT + '   <- send this to the others'));
  console.log('\n  Host PIN for Dittu: ' + db.pin);
  console.log('  Votes are saved in data.json next to this file. Delete it to start fresh.\n');
});
