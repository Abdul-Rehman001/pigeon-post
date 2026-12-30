# Pigeon Post

A private, pixel-art messaging web app for a small circle of friends. You send a message by choosing how it travels, and the recipient opens it with a stepped pixel animation once it arrives.

> **Privacy note:** Messages are **not** end-to-end encrypted. Whoever runs the MongoDB database can read them — tell your friends before they share anything private.

## Stack

- **Config (`config/game.config.json`)** — single source of truth for app name, carriers (travel time, character limit, copy), avatars, and starter invite codes.
- **Backend (`server/`)** — Node.js, Express, TypeScript, Socket.IO, MongoDB (`mongoose`).
  - Collections match the blueprint: `users`, `invites`, `friendships`, `messages`.
  - Server sets `sentAt` and `deliverAt` and **never** projects or emits `body` to the recipient before `deliverAt`.
  - 1-second delivery scheduler marks due messages atomically and emits Socket.IO arrival events; login/connect always syncs from MongoDB so restarts lose nothing.
- **Frontend (`web/`)** — Next.js (App Router), TypeScript, crisp integer-scaled PNG sprite sheets animated with CSS `steps()`, Web Audio 8-bit sound cues, mobile-friendly layout, and full `prefers-reduced-motion` support.
- **Sprites (`scripts/generate-sprites.mjs` -> `web/public/sprites/`)** — pure Node PNG generator producing 16×16 avatars, village landmarks, 4-frame travel strips, and full opening sprite sheets (`open-superfast.png`, `open-letter.png`, `open-pigeon.png`). Swap any PNG with your own Piskel or Aseprite exports.

## Quick start (local)

1. **Install dependencies**
   ```bash
   npm run install:all
   ```

2. **Environment files**
   - Copy `server/.env.example` to `server/.env` (set `JWT_SECRET` and `MONGODB_URI` if needed).
   - Copy `web/.env.example` to `web/.env.local` if your server isn't on `http://localhost:4000`.

3. **Start MongoDB**
   Make sure `mongod` is running locally (default `mongodb://127.0.0.1:27017/pigeon_post`).

4. **Start both servers together** (seeds starter invite codes automatically and prints them)
   ```bash
   npm run dev
   ```
   Or run them separately with `npm run dev:server` and `npm run dev:web`.
   Starter invite codes include `VILLAGE-01`, `POST-2026`, `PIGEON-01`, `LETTER-02`, and `PARCEL-03`.
   Open `http://localhost:3000`.

## Tuning carriers or renaming the app

Edit **`config/game.config.json`** — both the backend and frontend read from it directly.

- `superfast`: 10s, 280 chars — parcel pops open
- `letter`: 300s (5m), 2,000 chars — wax seal breaks and page unfolds
- `pigeon`: 1,800s (30m), 140 chars — pigeon lands and you untie a scroll

## Regenerating sprites

```bash
npm run sprites
```

## Screens

1. **Gate (`/`)** — log in or claim an invite code, pick a starter pixel avatar.
2. **Village (`/village`)** — interactive mailbox (flag pops up on arrival), writing desk, journey signpost, keepsake box, and friends' cottages.
3. **Writing desk (`/write`)** — pick a friend, choose a carrier, write text, send off (no cancelling in transit).
4. **Journey (`/journey`)** — watch incoming & outgoing mail cross stepped sky lanes with live countdowns (incoming text stays hidden).
5. **Opening (`/open/[id]`)** — full-screen stepped opening animation (under 3s, skippable, reduced-motion safe), then the letter.
6. **Keepsake box (`/keepsake`)** — past received & sent letters, filterable by friend and direction, with replay opening on request.
7. **Settings (`/settings`)** — avatar picker, sound mute/test, readable font toggle, friend code, and invite code generator.
