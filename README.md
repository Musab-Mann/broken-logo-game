# Broken Tech Logo Challenge

Real-time multiplayer logo quiz. Node + Socket.IO server, React + TypeScript + Tailwind client.
No database, no paid APIs. All game state is in memory, so run exactly **one** server instance.

## What is new in this version

- **Phones now show the broken logo** (plus the 4 answers, a 10 s countdown, instant green/red feedback, +100 and speed bonus, and live rank with up/down movement). Feedback stays private to each phone.
- Full visual redesign for the projector and phones: glass cards, 3D logo stage, animated timer ring, sliding leaderboard, podium and confetti finale.
- **Public deployment**: players can join from any network or mobile data. Host is protected by a host key.
- Game logic, scoring, question order, answers and your 20 images are unchanged.

## Run locally (Windows PowerShell)

```powershell
npm install          # first time only
npm run play         # builds the client, then starts the server
```

Open **http://localhost:3000/host** on the laptop and scan the QR with phones on the same Wi-Fi.
Allow Node.js through the Windows firewall on *Private* networks when asked.
Check images at http://localhost:3000/admin. Replace any file in `public\logos` at any time.

## Deploy publicly (so phones on any network or mobile data can join)

Any host that runs Node and supports WebSockets works. Render's free plan is the simplest:

1. Put this folder in a GitHub repository (the images in `public/logos` must be included).
2. On https://render.com choose **New > Blueprint**, pick the repository. It reads `render.yaml`.
   (Or **New > Web Service** with: Build `rm -f package-lock.json && npm install --include=dev && npm run build`, Start `npx tsx server/index.ts`, Health check `/healthz`.)
3. In the service's **Environment** tab, copy the generated `HOST_KEY` (or set your own long password).
4. When it is live, open `https://YOUR-APP.onrender.com/host`, enter the host key, and project that page.
   The QR code automatically contains the public https address, so phones join from anywhere.

Event-day tips:
- Free Render services sleep after ~15 minutes idle and take up to a minute to wake. Open `/host` about 10 minutes before the event and check the QR code once. Paid plans do not sleep.
- Keep a single instance. Do not enable autoscaling (game state lives in memory).
- If you ever restart the server mid-event, the game resets; start a new session.
- Other hosts (Railway, Fly.io, a VPS): build with `npm install --include=dev && npm run build`, start with `npx tsx server/index.ts`, set `HOST_KEY`. Optional `PUBLIC_URL=https://your-domain` forces the QR address.

## Settings (environment variables)

| Variable | Purpose |
|---|---|
| `HOST_KEY` | Host password. When set, host controls and `/admin` need it from any device. When not set, only the laptop itself can host (local mode). |
| `PUBLIC_URL` | Force the address inside the QR code (normally detected automatically). |
| `PORT` | Server port (default 3000; hosting platforms set it for you). |
| `HOST_IP` | Local mode only: force the Wi-Fi address used in the QR code. |

## Test

With the server running locally, in a second PowerShell window:

```powershell
npm run simulate          # 70 bots play all 20 questions (about 5 minutes)
npm run typecheck
```

For a public deployment, run `$env:URL="https://YOUR-APP.onrender.com"; $env:HOST_KEY="your-key"; npm run simulate` to load-test it.

## Notes

- Images 01 to 03 are named `...png.png` in your folder. They work as they are; the game matches files by their number prefix, so no renaming is needed.
- Players can only download the picture of the current (and already played) question, never upcoming ones, so nobody can peek at answers from the network traffic.
