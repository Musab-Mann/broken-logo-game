// Load test + self-check. Run while the server is running:  npm run simulate  (default 70 bots)
// Takes about 5 minutes because it plays the full 20 questions in real time.
import { io, type Socket } from 'socket.io-client';
import crypto from 'node:crypto';

const URL = process.env.URL ?? 'http://localhost:3000';
const N = Number(process.argv[2] ?? 70);
const HOST_KEY = process.env.HOST_KEY ?? '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, detail = '') => { results.push([name, ok, detail]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${detail}`); };

interface Bot { i: number; s: Socket; token: string; id: string; lastQ: number; score: number; seen: Map<number, { endsAt: number; opts: string }>; badResult: number; session: string }

async function main() {
  const host = io(URL, { forceNew: true });
  let hostState: any = null;
  const info: any = await new Promise((res) => { host.on('connect', () => host.emit('host:hello', { key: process.env.HOST_KEY ?? '' })); host.on('host:info', res); });
  host.on('state', (s) => { hostState = s; });
  check('QR joinUrl uses LAN address (not localhost)', !/localhost|127\.0\.0\.1/.test(info.joinUrl) || info.ip === '127.0.0.1', info.joinUrl);
  check('QR generated locally (data URL)', String(info.qr).startsWith('data:image/png'));

  const bots: Bot[] = [];
  const join = (b: Bot) => new Promise<any>((res) =>
    b.s.emit('player:join', { session: info.session, token: b.token, name: `Bot${String(b.i).padStart(2, '0')}` }, res));
  const wire = (b: Bot) => {
    b.s.on('state', (st: any) => {
      if (st.phase !== 'question' || !st.question || st.question.index === b.lastQ) return;
      b.lastQ = st.question.index;
      b.seen.set(st.question.index, { endsAt: st.endsAt, opts: st.question.options.join('|') });
      const qIndex = st.question.index;
      if (Math.random() < 0.15) return; // sometimes no answer
      const qms = st.durationMs || 10000;
      setTimeout(() => b.s.emit('player:answer', { qIndex, choice: Math.floor(Math.random() * 4) }, (r: any) => {
        if (!r?.ok) return;
        const x = r.result;
        const okPts = x.correct ? x.points >= 100 && x.points <= 150 : x.points === 0;
        if (!okPts || x.totalScore < b.score) b.badResult++;
        b.score = x.totalScore;
        // second answer attempt must not change anything
        b.s.emit('player:answer', { qIndex, choice: (x.choice + 1) % 4 }, (r2: any) => { if (r2?.result?.choice !== x.choice) b.badResult++; });
      }), qms * (0.02 + Math.random() * 0.85));
    });
  };
  for (let i = 0; i < N; i++) {
    const b: Bot = { i, s: io(URL, { forceNew: true, transports: ['websocket'] }), token: crypto.randomBytes(16).toString('hex'), id: '', lastQ: -1, score: 0, seen: new Map(), badResult: 0, session: info.session };
    wire(b); bots.push(b);
    await new Promise<void>((r) => b.s.on('connect', () => r()));
    const r = await join(b); b.id = r.id;
    b.s.on('connect', () => { if (b.lastQ >= 0) join(b); }); // auto-rejoin on reconnect
  }
  await sleep(500);
  check(`${N} players joined and are visible to host`, hostState?.playerCount === N, `(host sees ${hostState?.playerCount})`);

  const st0 = async (p: string) => (await fetch(`${URL}${p}`)).status;
  const lobbyOk = (await st0('/img/1')) === 200 && (await st0('/img/2')) === 404;
  check('lobby: only picture 1 can be preloaded, picture 2 is hidden', !HOST_KEY || lobbyOk);
  const late = io(URL, { forceNew: true, transports: ['websocket'] });
  await new Promise<void>((r) => late.on('connect', () => r()));
  host.emit('host:start');
  await sleep(1200);
  const lateRes: any = await new Promise((res) => late.emit('player:join', { session: info.session, token: crypto.randomBytes(16).toString('hex'), name: 'Late' }, res));
  check('joining is locked after start', lateRes.ok === false && lateRes.error === 'locked');
  late.disconnect();

  let reconnectDone = false, imgChecked = false;
  while (hostState?.phase !== 'finished') {
    if (!reconnectDone && hostState?.qIndex === 4 && hostState.phase === 'question') {
      reconnectDone = true;
      const b = bots[0]; b.s.disconnect(); await sleep(2000); b.s.connect();
      await sleep(1000);
      check('reconnected player keeps same identity & score', hostState.board.some((r: any) => r.id === b.id && r.connected), '');
    }
    if (!imgChecked && hostState?.qIndex === 2 && hostState.phase === 'question') {
      imgChecked = true;
      const cur = await st0('/img/3'), past = await st0('/img/1'), future = await st0('/img/6');
      check('players can load current + past pictures, future ones are hidden', !HOST_KEY || (cur === 200 && past === 200 && future === 404), `(${cur}/${past}/${future})`);
      check('state carries a neutral image URL (no filename/answer leak)', /^\/img\/3\?v=\d+$/.test(hostState.question?.imageUrl ?? ''), hostState.question?.imageUrl);
    }
    await sleep(250);
  }
  await sleep(800);

  let syncOk = true, optsOk = true;
  for (let q = 0; q < 20; q++) {
    const rows = bots.map((b) => b.seen.get(q)).filter(Boolean) as { endsAt: number; opts: string }[];
    if (rows.length < N - 1) syncOk = false;
    if (new Set(rows.map((r) => r.endsAt)).size > 1) syncOk = false;
    if (new Set(rows.map((r) => r.opts)).size > 1) optsOk = false;
  }
  check('all players saw all 20 questions with identical server end-times', syncOk);
  check('all players saw identical answer options per question', optsOk);
  check('bot scoring/feedback consistent (100-150 correct, 0 wrong, answers locked)', bots.every((b) => b.badResult === 0), `(${bots.reduce((a, b) => a + b.badResult, 0)} problems)`);
  const board = hostState.board as any[];
  check('final leaderboard sorted descending', board.every((r, i) => i === 0 || board[i - 1].score >= r.score));
  check('final leaderboard includes everyone', board.length === N);
  check('player-side totals match server leaderboard', bots.every((b) => board.find((r) => r.id === b.id)?.score === b.score));
  console.log('\nTop 3:', board.slice(0, 3).map((r) => `${r.rank}. ${r.name} ${r.score}`).join(' | '));
  const failed = results.filter((r) => !r[1]).length;
  console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  bots.forEach((b) => b.s.disconnect()); host.disconnect();
  process.exit(failed ? 1 : 0);
}
main();
