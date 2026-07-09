<div align="center">

# ⬡ SysVERSE

**Design, validate, and cost-estimate system architectures — right in your browser.**

A system design practice tool. Drag components onto a canvas, wire them together, and get instant feedback on architectural flaws and a monthly cost estimate — like a whiteboard interview that talks back.

[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React_18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

<!-- Add a screenshot or GIF of the canvas here — it's the single best upgrade for this page.
<img src="docs/screenshot.png" alt="SysVERSE canvas" width="800" />
-->

</div>

---

## ✨ Features

- 🎨 **Drag-and-drop canvas** — build architectures from 10 typed components (clients, CDNs, load balancers, API gateways, services, caches, databases, object storage, queues, workers) powered by [ReactFlow](https://reactflow.dev/)
- ⚙️ **Deep per-node configuration** — every component has a real config schema: DB shards & replicas, cache strategy & TTL, LB algorithm & layer, queue partitions & retention, autoscaling, and more
- ✅ **Live architecture validation** — a rule engine inspects your graph as you build and flags errors, warnings, and info (unconnected components, missing replicas, capacity mismatches against your target RPS…)
- 💰 **Monthly cost estimation** — dial in DAU, requests per user, and payload size; get an itemized cost report per component, loosely modeled on real AWS/GCP rates
- 🔗 **Edge inspector** — click any connection to inspect and configure it
- 💾 **Save & load** — architectures persist to MongoDB per user; iterate on designs across sessions
- 📤 **Export as JSON** — download any design with full node/edge data and metadata
- 🔐 **JWT auth done right** — httpOnly cookies (no localStorage tokens), bcrypt password hashing, user ID always derived from the token server-side
- 🌗 **Light & dark themes** — with a hand-rolled design system and Phosphor icons

## 🏗️ How it's built

```
┌─────────────────────────┐        ┌──────────────────────┐
│  client/  (Vite, :5173) │  HTTP  │  server/  (Express,  │
│  React + TypeScript     │ ─────► │  :4000)              │
│  ReactFlow canvas       │ cookie │  JWT auth middleware │
│  Validation + pricing   │  auth  │  REST API            │
│  engines (client-side)  │        │  Mongoose ── MongoDB │
└─────────────────────────┘        └──────────────────────┘
```

| Layer | Tech |
|---|---|
| Frontend | React 18, TypeScript, Vite, ReactFlow, Tailwind CSS, Phosphor Icons |
| Backend | Node.js, Express, Mongoose (MongoDB) |
| Auth | JWT in httpOnly cookies, bcrypt |

**Design decisions worth noting:**

- One custom ReactFlow node type (`systemNode`) renders all 10 components from data — no per-component node classes.
- All component definitions, config schemas, validation rules, and pricing live in `constants/` as typed data, not scattered through components.
- No state library — ReactFlow state + React context for auth. Deliberately lean.

## 🚀 Getting started

**Prerequisites:** Node.js 18+, and a reachable MongoDB (local install or [Atlas](https://www.mongodb.com/atlas)).

**1. Clone**

```bash
git clone https://github.com/whynotramaa/SysVERSE.git
cd SysVERSE
```

**2. Server**

```bash
cd server
cp .env.example .env    # set JWT_SECRET and MONGODB_URI
npm install
npm run dev             # http://localhost:4000
```

**3. Client** (new terminal)

```bash
cd client
cp .env.example .env    # optional; defaults to http://localhost:4000
npm install
npm run dev             # http://localhost:5173
```

Open **http://localhost:5173**, register an account, and start dragging components onto the canvas.

### Environment variables

| Variable | Where | Default | Notes |
|---|---|---|---|
| `MONGODB_URI` | server | `mongodb://localhost:27017/sysverse` | |
| `JWT_SECRET` | server | dev fallback | **Set a real secret outside local dev** |
| `PORT` | server | `4000` | |
| `CLIENT_URL` | server | `http://localhost:5173` | CORS origin |
| `VITE_API_URL` | client | `http://localhost:4000` | |

## 📡 API

All architecture routes require authentication (JWT cookie).

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/auth/register` | Create an account |
| `POST` | `/api/auth/login` | Log in, sets httpOnly cookie |
| `GET` | `/api/auth/me` | Current user |
| `GET` | `/api/architectures` | List your saved designs |
| `POST` | `/api/architectures` | Save a new design |
| `GET` | `/api/architectures/:id` | Load one design |
| `PUT` | `/api/architectures/:id` | Update a design |
| `DELETE` | `/api/architectures/:id` | Delete a design |

## 🗺️ Roadmap

- [x] **Phase 1** — auth, canvas, typed configurable nodes, save/load, JSON export
- [x] Architecture validation engine
- [x] Cost estimation with traffic modeling
- [ ] Edge-level protocols & async patterns (sync/async, pub-sub animation)
- [ ] Traffic simulation — watch requests flow through your design
- [ ] Shareable read-only links
- [ ] Curated practice scenarios ("design a URL shortener", "design a news feed")

## 🤝 Contributing

Issues and PRs are welcome. If you're adding a new component type, everything you need lives in `client/src/constants/` — `nodeTypes.ts`, `configSchema.ts`, `validatorRules.ts`, and `pricing.ts`.

## 📄 License

MIT

---

<div align="center">
Built by <a href="https://github.com/whynotramaa">Rama</a> & <a href="https://github.com/abhishekcodes166">Abhishek Jha</a>
</div>
