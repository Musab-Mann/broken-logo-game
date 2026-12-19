# Vercel deployment

This branch contains the Next.js App Router conversion and serverless multiplayer API. The original `main` branch is unchanged.

## Features moved to the Vercel architecture

- Existing React player, host and admin screens retained.
- Serverless HTTP polling replaces the long-running Socket.IO/Express process.
- Game/session/player/answer state is stored in Upstash Redis.
- Question and reveal deadlines are stored as timestamps, so game progress does not depend on a running server timer.
- Host controls are protected by `HOST_KEY`.
- Logo files are stored under `assets/logos`, outside the public static directory; image API only serves the current/previously revealed question image, the next image during reveal, or images to the authenticated host.
- All 20 original logo images were moved without recompression or renaming.

## Vercel environment variables

Set these in Vercel Project Settings → Environment Variables for Production, Preview and Development:

- `UPSTASH_REDIS_REST_URL` — Upstash Redis REST URL
- `UPSTASH_REDIS_REST_TOKEN` — Upstash Redis REST token
- `HOST_KEY` — a long, private host password (create your own; do not commit it)
- Optional: `PUBLIC_URL` — only if you want to override the deployment URL used in the QR code

Use the same Upstash database for all Vercel environments that should share the same game data, or separate databases for isolation. Never paste secrets into chat or GitHub.

## Deploy

Import the GitHub repository and choose branch `nextjs-vercel`. Framework preset: Next.js. Build command: `npm run build`; output directory: leave default. Install command: `npm install`.

Open `/host` on the deployed site, enter the `HOST_KEY`, and scan the QR code with player phones. `/admin` is the protected image preview.

## Important validation

A successful deployment build is not yet the same as a verified live multiplayer test. Before using it for an event, test host sign-in, 2+ players joining from separate devices, all 20 questions, answer locking, speed scoring, pause/resume, restart, new session, and reconnect behavior. Vercel production logs and the Upstash database should be checked if any test fails.
