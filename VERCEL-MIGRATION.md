# Vercel migration status

This branch is the isolated Next.js migration workstream. The original `main` branch is unchanged.

## Preserved source assets

The original React game screens and the 20 logo files under `public/logos` remain in the repository. Do not delete or rename them during migration.

## Current stage

- [x] Add Next.js App Router shell for the existing player, host and admin screens.
- [ ] Replace Socket.IO's long-running Express server with Vercel Node.js API routes.
- [ ] Persist the complete game/session/player/answer state in Upstash Redis with atomic updates.
- [ ] Implement reconnect-safe polling and server-time-based question/reveal transitions.
- [ ] Protect unrevealed logo images (do not expose all quiz images as public static files).
- [ ] Add Vercel environment-variable validation and host authentication.
- [ ] Run typecheck, production build and multi-browser end-to-end tests before deployment.

The app is not deployment-ready until every unchecked item is implemented and tested. The existing Socket.IO client still requires its original server at this stage.

## Environment variables planned

- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `HOST_KEY`
