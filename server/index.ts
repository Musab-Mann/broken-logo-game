import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import QRCode from 'qrcode';
import type { AnswerResult, GameState, HostInfo, LogoSlot, Phase, PlayerRow } from '../src/types';

// ---------------------------------------------------------------- config
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOGO_DIR = path.join(ROOT, 'public', 'logos');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 3000;
const ALLOW_REMOTE_HOST = process.env.ALLOW_REMOTE_HOST === '1';
// Public deployment: set HOST_KEY (the host password) and optionally PUBLIC_URL (e.g. https://my-game.onrender.com)
const HOST_KEY = process.env.HOST_KEY || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const QUESTION_MS = Number(process.env.QUESTION_MS) || 10_000; // only override for automated tests
const REVEAL_MS = Number(process.env.REVEAL_MS) || 5_000;
const MAX_PLAYERS = 150;
const EXTS = ['.png', '.jpg', '.jpeg', '.webp'];

const LOGOS: [string, string][] = [
  ['01-github', 'GitHub'], ['02-microsoft', 'Microsoft'], ['03-google', 'Google'], ['04-apple', 'Apple'],
  ['05-amazon', 'Amazon'], ['06-meta', 'Meta'], ['07-openai', 'OpenAI'], ['08-nvidia', 'NVIDIA'],
  ['09-docker', 'Docker'], ['10-python', 'Python'], ['11-javascript', 'JavaScript'], ['12-react', 'React'],
  ['13-android', 'Android'], ['14-linux', 'Linux'], ['15-aws', 'AWS'], ['16-azure', 'Azure'],
  ['17-firebase', 'Firebase'], ['18-figma', 'Figma'], ['19-slack', 'Slack'], ['20-linkedin', 'LinkedIn'],
];
const TOTAL = LOGOS.length;

// ---------------------------------------------------------------- logos (re-scanned live, so replacing a file just works)
let logoCache: { at: number; slots: LogoSlot[] } = { at: 0, slots: [] };
function logoSlots(): LogoSlot[] {
  const now = Date.now();
  if (now - logoCache.at < 1000 && logoCache.slots.length) return logoCache.slots;
  let files: string[] = [];
  try { files = fs.readdirSync(LOGO_DIR); } catch { /* folder missing */ }
  const good = files.filter((f) => EXTS.includes(path.extname(f).toLowerCase()));
  const slots = LOGOS.map(([stem, name], i) => {
    const prefix = stem.slice(0, 3); // "01-"
    const file =
      good.find((f) => path.parse(f).name.toLowerCase() === stem) ??
      good.find((f) => f.toLowerCase().startsWith(prefix)) ?? null;
    let v = 0;
    if (file) { try { v = Math.floor(fs.statSync(path.join(LOGO_DIR, file)).mtimeMs); } catch { /* ignore */ } }
    return {
      index: i + 1, expected: `${stem}.png`, displayName: name, file, v,
      url: file ? `/logos/${encodeURIComponent(file)}?v=${v}` : null,
    } as LogoSlot;
  });
  logoCache = { at: now, slots };
  return slots;
}

// ---------------------------------------------------------------- network helpers
function lanAddresses() {
  const out: { name: string; address: string; score: number }[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      const fam = String(a.family);
      if ((fam !== 'IPv4' && fam !== '4') || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 0;
      if (/vethernet|virtualbox|vmware|wsl|docker|hyper-v|vpn|tailscale|bluetooth|loopback/i.test(name)) score -= 10;
      if (/wi-?fi|wlan|wireless/i.test(name)) score += 5;
      if (a.address.startsWith('192.168.')) score += 3;
      else if (a.address.startsWith('10.')) score += 2;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a.address)) score += 1;
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}
const ownAddresses = () =>
  new Set(Object.values(os.networkInterfaces()).flat().filter(Boolean).map((a) => a!.address));
function isLocalAddress(addr?: string | null) {
  if (!addr) return false;
  const a = addr.replace(/^::ffff:/, '');
  return a === '127.0.0.1' || a === '::1' || ownAddresses().has(a);
}
const keyOk = (key: unknown) => {
  const a = Buffer.from(String(key ?? '')), b = Buffer.from(HOST_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
/** Host rights: with HOST_KEY set (public deployment) the key is required; otherwise only the laptop itself. */
const hostAuthorized = (addr: string | undefined | null, key: unknown) =>
  HOST_KEY ? keyOk(key) : ALLOW_REMOTE_HOST || isLocalAddress(addr);
let hostOrigin = ''; // origin the host page was opened from (used for the QR code on public deployments)
let hostIp = process.env.HOST_IP || lanAddresses()[0]?.address || '127.0.0.1';

// ---------------------------------------------------------------- game state (in memory only)
interface Player {
  token: string; id: string; name: string; score: number; correct: number;
  connected: boolean; sockets: Set<string>; joinedAt: number;
}
interface QData { displayName: string; options: string[]; correctIndex: number }

const makeCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(6), (b) => A[b % A.length]).join('');
};
const shuffle = <T,>(arr: T[]): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

let session = makeCode();
let phase: Phase = 'lobby';
let paused = false;
let qIndex = -1;
let questions: QData[] = [];
const players = new Map<string, Player>(); // by secret token
const answers = new Map<string, AnswerResult>(); // by token, current question only
let board: Omit<PlayerRow, 'connected'>[] = [];
let phaseEndsAt = 0;
let remainingOnPause = 0;
let timer: NodeJS.Timeout | null = null;

function buildQuestions(): QData[] {
  const names = LOGOS.map((l) => l[1]);
  return LOGOS.map(([, name]) => {
    const others = shuffle(names.filter((n) => n !== name)).slice(0, 3);
    const options = shuffle([name, ...others]);
    return { displayName: name, options, correctIndex: options.indexOf(name) };
  });
}

function snapshot() {
  const sorted = [...players.values()].sort((a, b) => b.score - a.score || b.correct - a.correct || a.joinedAt - b.joinedAt);
  let rank = 0;
  board = sorted.map((p, i) => {
    const prev = sorted[i - 1];
    if (!prev || prev.score !== p.score || prev.correct !== p.correct) rank = i + 1;
    return { id: p.id, name: p.name, score: p.score, correct: p.correct, rank };
  });
}

function publicState(): GameState {
  const now = Date.now();
  const q = phase === 'question' || phase === 'reveal' ? questions[qIndex] : undefined;
  const slots = logoSlots();
  const slot = qIndex >= 0 ? slots[qIndex] : null;
  const imgUrl = (n: number) => (slots[n]?.file ? `/img/${n + 1}?v=${slots[n].v ?? 0}` : null);
  const nextN = phase === 'lobby' ? 0 : phase === 'reveal' && qIndex + 1 < TOTAL ? qIndex + 1 : -1;
  const byId = new Map([...players.values()].map((p) => [p.id, p]));
  return {
    serverTime: now, phase, paused, qIndex, total: TOTAL,
    question: q && slot ? { index: qIndex, imageUrl: imgUrl(qIndex), imageFile: slot.expected, options: q.options } : null,
    nextImageUrl: nextN >= 0 ? imgUrl(nextN) : null,
    endsAt: paused ? now + remainingOnPause : phaseEndsAt,
    durationMs: phase === 'question' ? QUESTION_MS : phase === 'reveal' ? REVEAL_MS : 0,
    correctIndex: phase === 'reveal' && q ? q.correctIndex : null,
    answeredCount: answers.size,
    playerCount: players.size,
    connectedCount: [...players.values()].filter((p) => p.connected).length,
    board: board.map((r) => ({ ...r, connected: byId.get(r.id)?.connected ?? false })),
    joinLocked: phase !== 'lobby',
    missing: phase === 'lobby' ? logoSlots().filter((l) => !l.file).map((l) => l.expected) : [],
  };
}

let io: Server;
const broadcast = () => io.to('host').to('players').emit('state', publicState());
let bt: NodeJS.Timeout | null = null;
const scheduleBroadcast = () => { if (!bt) bt = setTimeout(() => { bt = null; broadcast(); }, 150); };

// ---------------------------------------------------------------- game flow (all timing is server-side)
function clearTimer() { if (timer) clearTimeout(timer); timer = null; }
function schedule(ms: number, fn: () => void) {
  clearTimer();
  phaseEndsAt = Date.now() + ms;
  timer = setTimeout(fn, ms);
}
function startQuestion(i: number) {
  qIndex = i; phase = 'question'; answers.clear();
  schedule(QUESTION_MS, endQuestion);
  broadcast();
}
function endQuestion() { snapshot(); phase = 'reveal'; schedule(REVEAL_MS, nextQuestion); broadcast(); }
function nextQuestion() { qIndex + 1 >= TOTAL ? finish() : startQuestion(qIndex + 1); }
function finish() { clearTimer(); paused = false; phase = 'finished'; snapshot(); broadcast(); }

function startGame() {
  if (phase !== 'lobby' || players.size === 0) return;
  questions = buildQuestions();
  startQuestion(0);
}
function pauseGame() {
  if (paused || (phase !== 'question' && phase !== 'reveal')) return;
  remainingOnPause = Math.max(0, phaseEndsAt - Date.now());
  clearTimer(); paused = true; broadcast();
}
function resumeGame() {
  if (!paused) return;
  paused = false;
  schedule(remainingOnPause, phase === 'question' ? endQuestion : nextQuestion);
  broadcast();
}
function resetGame(keepPlayers: boolean) {
  clearTimer(); paused = false; phase = 'lobby'; qIndex = -1; questions = []; answers.clear();
  if (keepPlayers) {
    for (const p of players.values()) { p.score = 0; p.correct = 0; }
  } else {
    io.to('players').emit('session:ended');
    io.in('players').socketsLeave('players');
    players.clear();
    session = makeCode();
  }
  snapshot(); broadcast(); void sendHostInfo();
}

// ---------------------------------------------------------------- host info / QR (generated locally)
async function hostInfo(): Promise<HostInfo> {
  const base = PUBLIC_URL || hostOrigin || `http://${hostIp}:${PORT}`;
  const joinUrl = `${base}/?s=${session}`;
  const qr = await QRCode.toDataURL(joinUrl, {
    width: 800, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0b1230', light: '#ffffff' },
  });
  return { joinUrl, qr, ip: hostIp, ips: lanAddresses().map(({ name, address }) => ({ name, address })), port: PORT, session,
    isPublic: !!(PUBLIC_URL || hostOrigin) };
}
async function sendHostInfo() { io.to('host').emit('host:info', await hostInfo()); }

// ---------------------------------------------------------------- names
const cleanName = (raw: unknown) =>
  String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
function uniqueName(n: string) {
  const taken = new Set([...players.values()].map((p) => p.name.toLowerCase()));
  if (!taken.has(n.toLowerCase())) return n;
  for (let i = 2; ; i++) { const c = `${n.slice(0, 17)} ${i}`; if (!taken.has(c.toLowerCase())) return c; }
}

// ---------------------------------------------------------------- http
const app = express();
const server = http.createServer(app);
io = new Server(server, { pingInterval: 8000, pingTimeout: 10000 });

const hostOnly: express.RequestHandler = (req, res, next) =>
  hostAuthorized(req.socket.remoteAddress, req.query.k ?? req.header('x-host-key')) ? next() : void res.status(403).send('Host only');

fs.mkdirSync(LOGO_DIR, { recursive: true });
app.get('/healthz', (_q, r) => void r.send('ok'));
app.use('/logos', hostOnly, express.static(LOGO_DIR, {
  etag: false, lastModified: false, maxAge: 0, setHeaders: (r) => r.setHeader('Cache-Control', 'no-store'),
}));
// Players get the picture of the current question only (never future ones, so filenames/answers can't be peeked).
app.get('/img/:n', (req, res) => {
  const n = Number(req.params.n);
  const slot = Number.isInteger(n) ? logoSlots()[n - 1] : undefined;
  const allowed = !!slot?.file && (
    (phase !== 'lobby' && n - 1 <= qIndex) ||
    (phase === 'reveal' && n - 1 === qIndex + 1) ||
    (phase === 'lobby' && n === 1) ||
    hostAuthorized(req.socket.remoteAddress, req.query.k ?? req.header('x-host-key')));
  if (!allowed || !slot?.file) return void res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(LOGO_DIR, slot.file));
});
app.get('/api/logos', hostOnly, (_q, r) => { r.setHeader('Cache-Control', 'no-store'); r.json(logoSlots()); });
app.get('/api/session/:code', (q, r) => {
  r.setHeader('Cache-Control', 'no-store');
  r.json({ valid: q.params.code === session, locked: phase !== 'lobby' });
});
if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST));
  app.get('*', (_q, r) => r.sendFile(path.join(DIST, 'index.html')));
} else {
  app.get('*', (_q, r) => r.status(500).send('Client not built yet. Run: npm run build'));
}

// ---------------------------------------------------------------- sockets
io.on('connection', (socket: Socket) => {
  const host = (fn: (...a: any[]) => void) => (...a: any[]) => { if (socket.data.isHost) fn(...a); };

  socket.on('host:hello', async (data?: { key?: string }) => {
    if (!hostAuthorized(socket.handshake.address, data?.key))
      return void socket.emit('host:denied', { needKey: !!HOST_KEY, wrongKey: !!HOST_KEY && !!data?.key });
    const h = socket.handshake.headers;
    const hostHeader = String(h['x-forwarded-host'] ?? h.host ?? '');
    if (!PUBLIC_URL && hostHeader && !/^(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostHeader)) {
      const proto = String(h['x-forwarded-proto'] ?? 'https').split(',')[0].trim();
      hostOrigin = `${proto}://${hostHeader}`;
    }
    socket.data.isHost = true; socket.join('host');
    socket.emit('host:info', await hostInfo());
    socket.emit('state', publicState());
  });
  socket.on('host:start', host(startGame));
  socket.on('host:pause', host(pauseGame));
  socket.on('host:resume', host(resumeGame));
  socket.on('host:end', host(() => { if (phase !== 'lobby') finish(); }));
  socket.on('host:restart', host(() => resetGame(true)));
  socket.on('host:newSession', host(() => resetGame(false)));
  socket.on('host:setIp', host((addr: string) => {
    if (lanAddresses().some((a) => a.address === addr)) { hostIp = addr; void sendHostInfo(); }
  }));

  socket.on('player:join', (data: any, ack?: (r: unknown) => void) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!data || data.session !== session)
      return reply({ ok: false, error: 'invalid', message: 'This QR code is no longer valid. Scan the code on the projector again.' });
    const token = String(data.token ?? '').slice(0, 64);
    if (token.length < 16) return reply({ ok: false, error: 'invalid', message: 'Something went wrong. Scan the QR code again.' });
    let p = players.get(token);
    if (!p) {
      if (phase !== 'lobby') return reply({ ok: false, error: 'locked', message: 'This game has already started, so joining is closed.' });
      if (players.size >= MAX_PLAYERS) return reply({ ok: false, error: 'full', message: 'This game is full.' });
      const name = cleanName(data.name);
      if (!name) return reply({ ok: false, error: 'name', message: 'Enter your name to join.' });
      p = { token, id: crypto.randomBytes(6).toString('hex'), name: uniqueName(name), score: 0, correct: 0,
            connected: true, sockets: new Set(), joinedAt: Date.now() };
      players.set(token, p);
    }
    p.sockets.add(socket.id); p.connected = true;
    socket.data.token = token; socket.join('players');
    if (phase === 'lobby') snapshot();
    reply({ ok: true, id: p.id, name: p.name, score: p.score, answered: answers.get(token) ?? null });
    socket.emit('state', publicState());
    scheduleBroadcast();
  });

  socket.on('player:answer', (data: any, ack?: (r: unknown) => void) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const token: string | undefined = socket.data.token;
    const p = token ? players.get(token) : undefined;
    if (!p || !token || phase !== 'question' || paused) return reply({ ok: false, error: 'closed' });
    if (!data || data.qIndex !== qIndex) return reply({ ok: false, error: 'stale' });
    const choice = Number(data.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return reply({ ok: false, error: 'bad' });
    const existing = answers.get(token);
    if (existing) return reply({ ok: true, result: existing }); // locked: answers can never change
    const remaining = phaseEndsAt - Date.now();
    if (remaining < 0) return reply({ ok: false, error: 'closed' });
    const q = questions[qIndex];
    const correct = choice === q.correctIndex;
    const points = correct ? 100 + Math.round(50 * Math.min(1, remaining / QUESTION_MS)) : 0;
    p.score += points; if (correct) p.correct++;
    const result: AnswerResult = { qIndex, choice, correct, correctIndex: q.correctIndex, points, totalScore: p.score };
    answers.set(token, result);
    reply({ ok: true, result });
    scheduleBroadcast();
  });

  socket.on('disconnect', () => {
    const t: string | undefined = socket.data.token;
    const p = t ? players.get(t) : undefined;
    if (p) { p.sockets.delete(socket.id); if (!p.sockets.size) { p.connected = false; scheduleBroadcast(); } }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const missing = logoSlots().filter((l) => !l.file).length;
  console.log('\n  BROKEN TECH LOGO CHALLENGE is running\n');
  console.log(`  Host screen (open on the laptop):  http://localhost:${PORT}/host`);
  console.log(`  Image preview:                     http://localhost:${PORT}/admin`);
  console.log(`  Phones join through the QR code at: ${PUBLIC_URL || `http://${hostIp}:${PORT}`}/`);
  if (HOST_KEY) console.log('  Public mode: host key required on /host and /admin.');
  console.log(`  Images found: ${TOTAL - missing}/${TOTAL}  (folder: ${LOGO_DIR})`);
  if (hostIp === '127.0.0.1') console.log('\n  WARNING: no Wi-Fi/LAN address found. Connect to Wi-Fi, or set HOST_IP.');
  console.log('');
});
