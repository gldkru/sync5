# Sync5 Chat - Project Documentation

## 1. Overview
Sync5 is a multi-user chat application featuring a robust **Sync Engine** designed for offline-first capability, optimistic UI updates, and efficient incremental synchronization. It uses a client-server architecture where the server acts as the source of truth, but clients maintain a full local replica of their data.

## 2. Technology Stack

### Server (`apps/server`)
- **Runtime**: Node.js
- **Framework**: Hono (lightweight, standards-based)
- **Database**: SQLite (via `better-sqlite3`)
- **ORM**: Drizzle ORM
- **Auth**: better-auth
- **Validation**: Zod + Zod OpenAPI
- **Real-time**: `ws` (WebSocket)

### Client (`apps/web`)
- **Framework**: React 19 + Vite
- **State Management**: Zustand (Sync Store)
- **Data Fetching**: TanStack Query
- **Local Database**: Dexie (IndexedDB wrapper)
- **PWA**: Vite PWA (Service Workers for offline support)
- **Styling**: TailwindCSS

## 3. Sync Engine Architecture

The core of the application is the Sync Engine, which ensures data consistency between the server and multiple clients, even with intermittent connectivity.

### 3.1. Versioning Mechanism
- **Server Version**: A global, monotonically increasing 64-bit integer (`server_version`) tracks the state of the database.
- **Last Write Wins (LWW)**: Every synchronizable entity (`channels`, `messages`, `channel_members`) has a `last_write_server_version` field.
- **Atomic Updates**: When any record is created or updated, the server atomically increments the global version and assigns it to the record.

### 3.2. Synchronization Flow
1. **Pull Changes**:
   - Client sends `GET /api/sync?since=<lastSyncedVersion>`.
   - Server returns all records with `last_write_server_version > since`.
   - Response includes a `toVersion` (the new current version) and a list of changes.
   - **Pagination**: To prevent overload, changes are limited to 1000 per request. The client automatically pages through results using the `hasMore` flag.

2. **Apply Changes**:
   - Client iterates through changes.
   - **Upsert**: If the record is new or has a higher version than the local copy, it is saved.
   - **Delete**: If `deleted=true`, the local record is marked as deleted (Soft Delete).

3. **Push Changes (Optimistic UI)**:
   - User performs an action (e.g., send message).
   - Client immediately saves to IndexedDB with `pendingSync=1` and a temporary ID.
   - UI updates instantly.
   - Client sends REST request to server.
   - On success:
     - Server returns the real record with the authoritative ID and Version.
     - Client deletes the temporary record and saves the real one.
     - **Conflict Handling**: If a duplicate message arrives via WebSocket before the REST response, the sync logic detects it and prevents duplication.

### 3.3. Offline Support
- **IndexedDB**: All data is stored locally. The app reads from IndexedDB for rendering.
- **Service Worker**: Caches static assets and API responses (NetworkFirst strategy) to allow the app to load without internet.
- **Queueing**: Actions performed offline are stored as pending records. When online, the client attempts to sync them.

### 3.4. Real-time Updates
- **WebSocket**: Used for low-latency updates.
- **Events**: `new_message`, `message_updated`, `message_deleted`.
- **Resiliency**: On reconnection, the client automatically triggers a REST sync to catch up on any missed events.

## 4. Key Features & Fixes

During development, several critical edge cases were addressed:

1.  **Race Conditions**: Implemented atomic SQL updates for `server_version` to prevent version collisions.
2.  **Security**: WebSocket authentication now strictly validates session tokens.
3.  **Data Integrity**:
    - **Transaction Atomicity**: Channel creation and member addition are wrapped in transactions.
    - **Orphan Messages**: Messages created in offline channels are correctly re-linked when the channel receives its real ID.
4.  **Deleted Members**: The sync protocol explicitly handles member removal, ensuring users lose access to channels they are removed from.
5.  **Performance**:
    - **N+1 Query Fix**: Optimized sync endpoint to use batch queries (`IN (...)`).
    - **Pagination**: Large syncs are broken into manageable chunks.

## 5. Database Schema

### `server_version`
| Field | Type | Description |
|-------|------|-------------|
| id | Int | PK (always 1) |
| version | Int | Global counter |

### `channels`
| Field | Type | Description |
|-------|------|-------------|
| id | String | PK |
| name | String | |
| last_write_server_version | Int | Sync version |
| deleted_at | DateTime | Soft delete |

### `messages`
| Field | Type | Description |
|-------|------|-------------|
| id | String | PK |
| channel_id | String | FK -> channels |
| content | String | |
| last_write_server_version | Int | Sync version |
| deleted_at | DateTime | Soft delete |

*(Similar schema for `users` and `channel_members`)*

## 6. API Reference

### Sync
- `GET /api/sync`
  - Query: `since` (int), `limit` (int), `channelId` (optional)
  - Response: `{ toVersion: int, changes: Array, hasMore: boolean }`

### Channels
- `GET /api/channels` - List user's channels
- `POST /api/channels` - Create channel
- `POST /api/channels/:id/join` - Join channel

### Messages
- `GET /api/channels/:id/messages` - List messages
- `POST /api/channels/:id/messages` - Send message

## 7. Setup & Run

### Prerequisites
- Node.js 18+
- pnpm

### Installation
```bash
pnpm install
```

### Development
```bash
# Start both server and client
pnpm dev
```
- Client: http://localhost:4001
- Server: http://localhost:4000
- Swagger UI: http://localhost:4000/api/docs

### Build
```bash
pnpm build
```

## 8. Future Improvements
- **Vector Clocks**: For more granular conflict resolution in distributed scenarios.
- **End-to-End Encryption**: Encrypting message content before sending to server.
- **File Attachments**: Syncing binary data (images/files).
