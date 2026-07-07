# Sysverse — Phase 1

System design practice tool. React + Vite + TypeScript + ReactFlow + Tailwind on the front end, Express + MongoDB (mongoose) with JWT auth on the back end.

## Structure

- `client/` — Vite front end (port 5173)
- `server/` — Express API (port 4000)

## Setup

### Server

```bash
cd server
cp .env.example .env      # then fill in JWT_SECRET and MONGODB_URI
npm install
npm run dev
```

Requires a reachable MongoDB. The default URI is `mongodb://127.0.0.1:27017/sysverse`.

### Client

```bash
cd client
cp .env.example .env      # optional; defaults to http://localhost:4000
npm install
npm run dev
```

Open http://localhost:5173, register an account, and you land on the canvas.
