# Broken Tech Logo Challenge

A multiplayer 20-question tech-logo quiz built with Next.js, React, TypeScript and Upstash Redis for Vercel.

## Deploy on Vercel

1. Import this GitHub repository into Vercel.
2. Select the `nextjs-vercel` branch (the original `main` branch remains the original app).
3. Keep the detected Next.js framework settings and default build output.
4. Add these environment variables in Vercel for Production, Preview and Development:
   - `UPSTASH_REDIS_REST_URL` — from your Upstash Redis database's REST API section.
   - `UPSTASH_REDIS_REST_TOKEN` — from the same section.
   - `HOST_KEY` — create a long private password for the host screen.
   - Optional `PUBLIC_URL` — only if you need to override the Vercel deployment URL.
5. Deploy. Open `https://YOUR-APP.vercel.app/host`, enter your `HOST_KEY`, and show the QR code. Players scan it and join from their phones.
6. Open `/admin` on the host device to preview the 20 protected logo images.

Never commit secrets or paste the Redis URL/token into chat. If you add environment variables after a deployment, redeploy so the new values are applied.

## Routes

- `/` — player join/game screen (players arrive with the QR session code).
- `/host` — protected projector and game controls.
- `/admin` — protected preview of all 20 logo assets.

## Architecture

- Next.js App Router and serverless route handlers.
- Upstash Redis stores the session, players, questions, answers and scores.
- HTTP polling replaces the original long-running Socket.IO server. Server timestamps drive the 10-second question and 5-second reveal phases, so no in-memory server timer is required.
- Original logo image files are stored in `assets/logos`, not the public static directory. The image route only serves the active/revealed question (and the next image during reveal), or all images to a host authenticated with `HOST_KEY`.
- Up to 150 players; 20 questions; correct answer = 100 points plus up to 50 speed points.

## Local development

Create a local `.env.local` with the same three required variables, then run:

```bash
npm install
npm run dev
```

Open `http://localhost:3000/host`. A local HTTPS-capable setup is not required for the QR code when testing on localhost, but phones must be able to reach the host URL. For a true multi-device test, use the deployed HTTPS URL.

## Validation before an event

Test host sign-in, two or more separate player devices, all 20 questions, answer locking, speed scoring, pause/resume, restart, new session and reconnect behavior. A successful Vercel build alone does not prove a complete multiplayer event test; check Vercel Function logs and Upstash data if a test fails.
