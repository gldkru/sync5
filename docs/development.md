# Руководство по разработке

## Требования

- Node.js 18+ (рекомендуется 20+)
- pnpm 8+
- Git

---

## Установка

### 1. Clone Repository

```bash
git clone <repository-url>
cd sync5
```

### 2. Install Dependencies

```bash
pnpm install
```

### 3. Initialize Database

```bash
cd apps/server
pnpm db:push
cd ../..
```

### 4. Start Development Server

```bash
pnpm dev
```

Это запустит:

- **Server**: http://localhost:4000
- **Client**: http://localhost:4001

---

## Project Structure

```
sync5/
├── apps/
│   ├── server/              # Hono API server
│   │   ├── src/
│   │   │   ├── db/          # Database schema & connection
│   │   │   ├── lib/         # Utilities, auth, websocket
│   │   │   ├── routes/      # API routes
│   │   │   └── index.ts     # Server entry point
│   │   ├── data/            # SQLite database files
│   │   ├── drizzle/         # Generated migrations
│   │   └── package.json
│   │
│   └── web/                 # React client
│       ├── src/
│       │   ├── components/  # React components
│       │   ├── hooks/       # Custom hooks
│       │   ├── lib/         # DB service, auth client
│       │   ├── pages/       # Page components
│       │   ├── stores/      # Zustand stores
│       │   └── main.tsx     # Client entry point
│       └── package.json
│
├── packages/
│   ├── eslint-config/       # Shared ESLint config
│   └── typescript-config/   # Shared TypeScript config
│
├── docs/                    # Documentation
├── turbo.json               # Turborepo config
├── pnpm-workspace.yaml      # pnpm workspace config
└── package.json             # Root package.json
```

---

## Development Workflow

### Running Commands

**Root-level commands:**

```bash
# Run all dev servers (server + client)
pnpm dev

# Build all packages
pnpm build

# Lint all code
pnpm lint

# Type-check all code
pnpm check-types
```

**Package-specific commands:**

```bash
# Run server only
pnpm --filter @sync5/server dev

# Run client only
pnpm --filter @sync5/web dev

# Database commands
pnpm --filter @sync5/server db:push
pnpm --filter @sync5/server db:generate
pnpm --filter @sync5/server db:studio
```

---

## Database Management

### Initialize Database

```bash
cd apps/server
pnpm db:push
```

### Generate Migration

```bash
# 1. Edit schema in src/db/schema.ts
# 2. Generate migration
pnpm db:generate

# 3. Apply migration
pnpm db:push
```

### View Database

**Using Drizzle Studio:**

```bash
pnpm db:studio
```

**Using SQLite CLI:**

```bash
sqlite3 apps/server/data/app.db

sqlite> .tables
sqlite> SELECT * FROM users;
sqlite> .exit
```

---

## Code Style

### TypeScript

**Strict Mode:**

```json
{
  "strict": true,
  "noUnusedLocals": true,
  "noUnusedParameters": true,
  "noFallthroughCasesInSwitch": true
}
```

**Naming Conventions:**

- `PascalCase` для types, interfaces, components
- `camelCase` для variables, functions
- `UPPER_SNAKE_CASE` для constants

### ESLint

```bash
# Run linter
pnpm lint

# Fix auto-fixable issues
pnpm lint --fix
```

**Key Rules:**

- No `any` types
- Explicit return types for functions
- No unused variables
- Consistent imports order

---

## Testing

### Unit Tests (TODO)

```bash
pnpm test
```

**Test Structure:**

```typescript
// src/db/__tests__/version.test.ts
describe("incrementServerVersion", () => {
  it("should increment version atomically", () => {
    // test implementation
  });
});
```

### Integration Tests (TODO)

```bash
pnpm test:integration
```

### E2E Tests (TODO)

```bash
pnpm test:e2e
```

---

## Debugging

### Server Debugging

**Using Console Logs:**

```typescript
console.log("[Sync] Applied changes:", changes.length);
```

**Using VS Code Debugger:**

`.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "node",
      "request": "launch",
      "name": "Debug Server",
      "program": "${workspaceFolder}/apps/server/src/index.ts",
      "preLaunchTask": "npm: build-server",
      "outFiles": ["${workspaceFolder}/apps/server/dist/**/*.js"]
    }
  ]
}
```

### Client Debugging

**Browser DevTools:**

- Network tab для API requests
- Application > IndexedDB для локальной БД
- Console для logs

**React DevTools:**

```bash
# Install browser extension
https://react.dev/learn/react-developer-tools
```

---

## Common Tasks

### Add New API Endpoint

1. **Create route file:**

   ```typescript
   // apps/server/src/routes/example.ts
   import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";

   const app = new OpenAPIHono();

   const exampleRoute = createRoute({
     method: "get",
     path: "/",
     tags: ["Example"],
     responses: {
       200: {
         description: "Success",
         content: {
           "application/json": {
             schema: z.object({ message: z.string() }),
           },
         },
       },
     },
   });

   app.openapi(exampleRoute, (c) => {
     return c.json({ message: "Hello!" });
   });

   export default app;
   ```

2. **Register route:**

   ```typescript
   // apps/server/src/index.ts
   import exampleRoutes from "./routes/example";

   app.route("/api/example", exampleRoutes);
   ```

### Add New React Page

1. **Create page component:**

   ```typescript
   // apps/web/src/pages/Example.tsx
   export function ExamplePage() {
     return <div>Example Page</div>;
   }
   ```

2. **Add route:**

   ```typescript
   // apps/web/src/main.tsx
   import { ExamplePage } from './pages/Example';

   <Route path="/example" element={<ExamplePage />} />
   ```

### Add New Database Table

1. **Define schema:**

   ```typescript
   // apps/server/src/db/schema.ts
   export const examples = sqliteTable("examples", {
     id: text("id").primaryKey(),
     name: text("name").notNull(),
     lastWriteServerVersion: integer("last_write_server_version")
       .notNull()
       .default(0),
   });
   ```

2. **Generate migration:**

   ```bash
   pnpm --filter @sync5/server db:generate
   ```

3. **Apply migration:**
   ```bash
   pnpm --filter @sync5/server db:push
   ```

---

## Environment Variables

### Server (.env)

```bash
# Database
DATABASE_URL="./data/app.db"

# Better-Auth
BETTER_AUTH_SECRET="your-secret-key-here"
BETTER_AUTH_URL="http://localhost:4000"

# Server
PORT=4000
```

### Client (.env)

```bash
# API Base URL
VITE_API_BASE_URL="http://localhost:4000"

# WebSocket URL
VITE_WS_URL="ws://localhost:4000"
```

---

## Git Workflow

### Branch Naming

- `feature/add-typing-indicators`
- `fix/sync-race-condition`
- `docs/update-api-docs`

### Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add typing indicators
fix: resolve sync race condition
docs: update API documentation
refactor: simplify sync logic
test: add unit tests for sync engine
```

### Pull Request Process

1. Create feature branch
2. Make changes
3. Run linter: `pnpm lint`
4. Run type-check: `pnpm check-types`
5. Test manually
6. Create PR
7. Code review
8. Merge

---

## Performance Monitoring

### Server Performance

```typescript
// Measure endpoint latency
const start = Date.now();
const result = await doWork();
const latency = Date.now() - start;
console.log("[Perf] Operation took", latency, "ms");
```

### Client Performance

```typescript
// React DevTools Profiler
import { Profiler } from 'react';

<Profiler id="chat-view" onRender={onRenderCallback}>
  <ChatView />
</Profiler>
```

### Database Performance

```sql
-- Query plan
EXPLAIN QUERY PLAN SELECT * FROM messages WHERE channel_id = ?;

-- Execution time
.timer on
SELECT * FROM messages;
```

---

## Troubleshooting

### Port Already in Use

**Error:** `EADDRINUSE: address already in use :::4000`

**Solution:**

```bash
# Kill process on port 4000
lsof -ti:4000 | xargs kill -9

# Or use different port
PORT=4001 pnpm dev
```

### Database Locked

**Error:** `Error: database is locked`

**Solution:**

```bash
# Check for other processes
lsof apps/server/data/app.db

# Kill them or restart dev server
```

### pnpm install fails

**Error:** Various dependency errors

**Solution:**

```bash
# Clear cache
pnpm store prune

# Remove node_modules
rm -rf node_modules apps/*/node_modules packages/*/node_modules

# Reinstall
pnpm install
```

### TypeScript errors after git pull

**Solution:**

```bash
# Clean build artifacts
pnpm clean

# Rebuild
pnpm build
```

---

## VS Code Extensions

**Recommended:**

- ESLint
- Prettier
- TypeScript and JavaScript Language Features
- Tailwind CSS IntelliSense
- Prisma (для syntax highlighting)

**`.vscode/extensions.json`:**

```json
{
  "recommendations": [
    "dbaeumer.vscode-eslint",
    "esbenp.prettier-vscode",
    "bradlc.vscode-tailwindcss"
  ]
}
```

---

## CI/CD (Future)

### GitHub Actions

`.github/workflows/ci.yml`:

```yaml
name: CI

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v3
        with:
          node-version: "20"
          cache: "pnpm"
      - run: pnpm install
      - run: pnpm lint
      - run: pnpm type-check
      - run: pnpm test
```

---

## Links

- [Architecture](./architecture.md)
- [API Documentation](./api.md)
- [Sync Engine](./sync-engine.md)
- [Deployment](./deployment.md)
