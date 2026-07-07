You are building Phase 1 of a system design practice tool.
Stack: React + Vite + TypeScript + ReactFlow + Tailwind CSS
+ Phosphor Icons (phosphor-react) + Express + Node +
MongoDB (mongoose). Auth via JWT. No third-party auth
provider.

This phase produces a working, deployable slice:
  - Login / register
  - Drag-and-drop canvas with typed, configurable nodes
  - Save architecture to DB
  - Load saved architectures
  - Export canvas as JSON

────────────────────────────────────────────
VISUAL DESIGN
────────────────────────────────────────────

Dark theme throughout.

Palette:
  background:    #0a0a0a
  surface:       #111111
  surface-raised:#161616
  border:        #1f1f1f
  border-bright: #2a2a2a
  text-primary:  #e5e5e5
  text-muted:    #666666
  text-ghost:    #333333
  accent:        #6366f1   (indigo)
  accent-dim:    #4f46e5
  success:       #22c55e
  danger:        #ef4444

Canvas: #0a0a0a background, dot grid with #161616 dots,
24px spacing.

Sidebar: #111111, 220px wide, 1px right border #1f1f1f,
scrollable, groups nodes by category.

Node cards on canvas:
  - #161616 bg, 1px border #2a2a2a, 8px radius
  - 64px min-width, padding 12px
  - Icon (24px, indigo), label below (11px, #666),
    instance name below that (10px, #444, monospace)
  - Selected: border #6366f1, box-shadow 0 0 0 2px
    rgba(99,102,241,0.2)
  - Hover: border #2a2a2a to #3a3a3a transition

Edges:
  - Default: #2a2a2a, 1.5px stroke
  - Selected: #6366f1
  - Animated (prop-driven): dashed with dash-offset
    animation for async connections later

Font: Inter or system-ui for labels.
     Geist Mono for instance IDs and JSON.

────────────────────────────────────────────
AUTH (JWT, no third party)
────────────────────────────────────────────

Backend routes:
  POST /api/auth/register   { email, password, name }
  POST /api/auth/login      { email, password }
  GET  /api/auth/me         (protected, returns user)

JWT stored in httpOnly cookie, not localStorage.
Middleware: authenticateToken checks cookie on
protected routes.

Frontend:
  - /login  -- clean centered card, email + password
  - /register -- same style
  - On success redirect to /canvas
  - useAuth hook: { user, login, logout, loading }
  - Protected route wrapper component

No OAuth. No magic links. Keep it simple and correct.

────────────────────────────────────────────
MONGODB SCHEMA
────────────────────────────────────────────

User:
  _id, email (unique), passwordHash, name, createdAt

Architecture:
  _id
  userId        -- ref User
  title         -- string, default "Untitled"
  nodes         -- Array (ReactFlow node shape, see below)
  edges         -- Array (ReactFlow edge shape, see below)
  createdAt
  updatedAt

Backend routes:
  GET    /api/architectures          list user's saved
  POST   /api/architectures          create new
  GET    /api/architectures/:id      load one
  PUT    /api/architectures/:id      save/overwrite
  DELETE /api/architectures/:id      delete

All architecture routes protected by authenticateToken.
userId is read from JWT, never from request body.

────────────────────────────────────────────
NODE TYPES
────────────────────────────────────────────

Sidebar groups by category.
Each draggable item shows: icon + label.

FRONTEND
  Client         MonitorArrowUp

NETWORK
  CDN            CloudArrowDown
  Load Balancer  ArrowsSplit
  API Gateway    Funnel

COMPUTE
  Service        Cube

STORAGE
  Cache          Lightning
  Database       Database
  Object Storage HardDrive

ASYNC
  Queue          Queue
  Worker         Gear

────────────────────────────────────────────
DATA MODEL (define these types explicitly)
────────────────────────────────────────────

// types/index.ts

NodeType =
  'client' | 'cdn' | 'load-balancer' | 'api-gateway' |
  'service' | 'cache' | 'database' | 'object-storage' |
  'queue' | 'worker'

NodeConfig shape per type:

client:
  count: number           // default 1000
  protocol: 'http' | 'https' | 'ws'

cdn:
  provider: 'cloudflare' | 'cloudfront' | 'fastly' | 'custom'
  cachePolicy: 'aggressive' | 'moderate' | 'none'
  regions: string[]       // default []

load-balancer:
  algorithm: 'round-robin' | 'least-conn' | 'ip-hash'
  layer: 'L4' | 'L7'
  instanceCount: number   // default 1

api-gateway:
  auth: 'jwt' | 'api-key' | 'oauth' | 'none'
  rateLimit: number       // req/sec, default 1000
  protocol: 'http' | 'grpc' | 'graphql'

service:
  name: string
  language: 'node' | 'python' | 'go' | 'java' | 'custom'
  instanceCount: number   // default 1
  autoscaling: boolean    // default false

cache:
  engine: 'redis' | 'memcached' | 'custom'
  strategy: 'write-through' | 'write-back' | 'cache-aside'
  ttl: number             // seconds, default 3600
  sizeMb: number          // default 256

database:
  engine: 'postgres' | 'mysql' | 'mongo' |
          'cassandra' | 'dynamodb'
  shards: number          // default 1
  replicas: number        // default 0
  replicationMode: 'sync' | 'async'
  type: 'relational' | 'document' | 'wide-column' | 'kv'

object-storage:
  provider: 's3' | 'gcs' | 'r2' | 'custom'
  accessPattern: 'public' | 'private' | 'signed-url'
  versioning: boolean     // default false

queue:
  engine: 'kafka' | 'rabbitmq' | 'sqs' | 'custom'
  pattern: 'pub-sub' | 'point-to-point'
  retentionHours: number  // default 24
  partitions: number      // default 1

worker:
  triggerType: 'queue' | 'cron' | 'event'
  concurrency: number     // default 1
  language: 'node' | 'python' | 'go' | 'custom'

Each NodeConfig has its defaults applied on drop.

ReactFlow node shape:
{
  id: string,             // "{nodeType}-{nanoid(6)}"
  type: 'systemNode',     // always this, one custom type
  position: { x, y },
  data: {
    nodeType: NodeType,
    label: string,        // user-editable, default = id
    config: NodeConfig    // typed per nodeType
  }
}

ReactFlow edge shape:
{
  id: string,
  source: string,
  target: string,
  sourceHandle: string | null,
  targetHandle: string | null,
  data: {
    protocol: null,       // Phase 2
    pattern: null,        // Phase 2
    animated: false
  }
}

────────────────────────────────────────────
CANVAS BEHAVIOR
────────────────────────────────────────────

1. Drag from sidebar, drop on canvas.
   Use ReactFlow onDrop + screenToFlowPosition.
   No hacked offset math.

2. On drop: create node with correct NodeType,
   apply default config for that type.

3. Nodes are draggable, selectable, deletable
   (backspace/delete key).

4. Edges: handles appear on node hover.
   Edges deletable on select + backspace.

5. Multi-select: shift+click or drag-select.

6. Toolbar above canvas (not inside it):
   [ Save ]  [ New ]  [ Export JSON ]
   Architecture title (editable inline, click to edit).

7. Save behavior:
   - If architecture has no _id: POST to create,
     store returned _id in local state.
   - If _id exists: PUT to update.
   - Show a subtle save indicator (not a modal).
     "Saved" fades in then out near the title.

8. Export JSON:
   Downloads a .json file with this shape:
   {
     "meta": {
       "title": string,
       "exportedAt": ISO string,
       "nodeCount": number,
       "edgeCount": number
     },
     "nodes": [ ...full node array ],
     "edges": [ ...full edge array ]
   }
   Filename: "{title}-{date}.json"

9. Load saved architectures:
   Sidebar has a second tab: "Saved".
   Lists user's architectures by title + date.
   Click to load (replaces current canvas,
   prompt if unsaved changes).

10. Empty canvas state:
    Center ghost text: "Drag a component to start"
    color #333, no icon needed.

────────────────────────────────────────────
FILE STRUCTURE
────────────────────────────────────────────

client/
  src/
    components/
      Canvas.tsx
      Sidebar.tsx
      Toolbar.tsx
      nodes/
        SystemNode.tsx
      auth/
        LoginPage.tsx
        RegisterPage.tsx
        ProtectedRoute.tsx
    hooks/
      useAuth.ts
      useArchitecture.ts
    constants/
      nodeTypes.ts        // all node definitions here
    types/
      index.ts
    lib/
      api.ts              // fetch wrapper with auth headers
    App.tsx

server/
  src/
    routes/
      auth.ts
      architectures.ts
    models/
      User.ts
      Architecture.ts
    middleware/
      auth.ts
    index.ts

────────────────────────────────────────────
HARD CONSTRAINTS
────────────────────────────────────────────

- JWT in httpOnly cookie only. Not localStorage.
- userId always from JWT in middleware,
  never trusted from request body.
- All node type definitions live in nodeTypes.ts.
  Zero hardcoded node data inside components.
- One custom ReactFlow node type: 'systemNode'.
  SystemNode.tsx reads data.nodeType to render
  the right icon. No DatabaseNode, CacheNode etc.
- No placeholder comments.
  No "// TODO: implement later".
  No "// add config here".
  Write real code or omit the feature entirely.
- nanoid for ID generation, not Math.random().
- Tailwind for all styling.
  No CSS modules. No styled-components.
  Arbitrary values [#0a0a0a] are fine.
- No Redux, Zustand, or any state library.
  ReactFlow state + useState + context for auth only.
- CORS configured on Express for
  localhost:5173 (Vite default).
- .env.example provided with all required vars listed.
