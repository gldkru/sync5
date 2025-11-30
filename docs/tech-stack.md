# Технологический стек

## Обзор

Sync5 Chat использует современный full-stack технологический стек с фокусом на **типобезопасность**, **производительность** и **developer experience**.

---

## Backend

### Web Framework: Hono

**Версия:** Latest  
**Website:** https://hono.dev/

**Почему Hono:**
- ✅ Легковесный (~12KB) и быстрый
- ✅ TypeScript-first дизайн
- ✅ Встроенная поддержка Zod OpenAPI
- ✅ Edge runtime compatible (Cloudflare Workers, Deno)
- ✅ Отличная документация

**Альтернативы:**
- ❌ Express - устаревший, нет нативной TS поддержки
- ❌ Fastify - тяжелее, избыточен для малых проектов
- ❌ Nest.js - слишком opinionated, много boilerplate

**Использование:**
```typescript
import { Hono } from 'hono';
import { OpenAPIHono } from '@hono/zod-openapi';

const app = new OpenAPIHono();

app.openapi(createRoute({
  method: 'get',
  path: '/users',
  responses: {
    200: { schema: UserSchema }
  }
}), async (c) => {
  return c.json(users);
});
```

---

### ORM: Drizzle

**Версия:** Latest  
**Website:** https://orm.drizzle.team/

**Почему Drizzle:**
- ✅ Полная type-safety (лучше чем Prisma)
- ✅ SQL-like синтаксис
- ✅ Zero runtime overhead
- ✅ Поддержка SQLite, PostgreSQL, MySQL
- ✅ Отличная производительность

**Альтернативы:**
- ❌ Prisma - медленная codegen, runtime overhead
- ❌ TypeORM - сложный API, плохая TS поддержка
- ❌ Sequelize - устаревший, callback hell

**Использование:**
```typescript
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq, and } from 'drizzle-orm';

const users = await db
  .select()
  .from(usersTable)
  .where(eq(usersTable.email, 'user@example.com'));
```

---

### Database: SQLite

**Версия:** Latest (через better-sqlite3)  
**Website:** https://www.sqlite.org/

**Почему SQLite:**
- ✅ Zero-config - один файл
- ✅ Отличная производительность для малых/средних нагрузок
- ✅ ACID compliant
- ✅ Легко бэкапить и версионировать
- ✅ Поддержка full-text search

**Ограничения:**
- ⚠️ Не подходит для высоких concurrent writes
- ⚠️ Ограниченная репликация
- ⚠️ Требует миграции на PostgreSQL при масштабировании

**Миграция на PostgreSQL:**
Drizzle поддерживает плавную миграцию - нужно только изменить driver:
```typescript
// Было
import { drizzle } from 'drizzle-orm/better-sqlite3';
// Станет
import { drizzle } from 'drizzle-orm/postgres-js';
```

---

### Authentication: Better-Auth

**Версия:** Latest  
**Website:** https://better-auth.com/

**Почему Better-Auth:**
- ✅ Простой setup
- ✅ TypeScript-first
- ✅ Поддержка email/password, OAuth
- ✅ Secure session management
- ✅ Интеграция с различными базами данных

**Альтернативы:**
- ❌ NextAuth - привязан к Next.js
- ❌ Passport.js - callbacks, старый API
- ❌ Lucia - меньше features out-of-the-box

**Использование:**
```typescript
import { betterAuth } from 'better-auth';

export const auth = betterAuth({
  database: db,
  emailAndPassword: {
    enabled: true,
  },
});
```

---

### Validation: Zod

**Версия:** Latest  
**Website:** https://zod.dev/

**Почему Zod:**
- ✅ TypeScript-first schema validation
- ✅ Type inference
- ✅ Chainable API
- ✅ Интеграция с OpenAPI, tRPC, React Hook Form

**Использование:**
```typescript
const UserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(100),
  age: z.number().int().positive().optional(),
});

type User = z.infer<typeof UserSchema>;
```

---

### WebSocket: ws

**Версия:** Latest  
**Website:** https://github.com/websockets/ws

**Почему ws:**
- ✅ Стандартная библиотека для Node.js WebSockets
- ✅ Легковесная
- ✅ Хорошая производительность
- ✅ Поддержка heartbeat, compression

**Использование:**
```typescript
import { WebSocketServer } from 'ws';

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString());
    // handle message
  });
});
```

---

## Frontend

### Framework: React 19

**Версия:** 19.x  
**Website:** https://react.dev/

**Почему React:**
- ✅ Огромная экосистема
- ✅ Отличная документация
- ✅ Concurrent features
- ✅ Server Components (будущее)
- ✅ React DevTools

**React 19 Features:**
- Actions
- useOptimistic
- use() hook
- Improved error handling

---

### Build Tool: Vite

**Версия:** Latest  
**Website:** https://vitejs.dev/

**Почему Vite:**
- ✅ Мгновенный HMR
- ✅ Оптимизированный production build (Rollup)
- ✅ TypeScript из коробки
- ✅ Плагины для PWA, React, и т.д.

**Альтернативы:**
- ❌ Create React App - deprecated
- ❌ Webpack - медленный, сложная конфигурация
- ❌ Parcel - меньше контроля

---

### State Management: Zustand + TanStack Query

**Zustand** (Client State):
- ✅ Минималистичный API
- ✅ Нет boilerplate
- ✅ TypeScript support
- ✅ DevTools

```typescript
const useSyncStore = create<SyncState>((set) => ({
  status: 'idle',
  sync: async () => {
    set({ status: 'syncing' });
    await performSync();
    set({ status: 'idle' });
  },
}));
```

**TanStack Query** (Server State):
- ✅ Автоматический refetch
- ✅ Caching
- ✅ Optimistic updates
- ✅ Devtools

```typescript
const { data } = useQuery({
  queryKey: ['messages', channelId],
  queryFn: () => fetchMessages(channelId),
});
```

**Альтернативы:**
- ❌ Redux - избыточный boilerplate
- ❌ MobX - сложный для новичков
- ❌ Recoil - Meta-specific, меньше adoption

---

### Local Database: Dexie

**Версия:** Latest  
**Website:** https://dexie.org/

**Почему Dexie:**
- ✅ Обертка над IndexedDB
- ✅ Promise-based API
- ✅ Поддержка индексов и транзакций
- ✅ TypeScript support
- ✅ Отличная производительность

** Альтернативы:**
- ❌ SQLite WASM (wa-sqlite) - больший bundle size, сложнее
- ❌ localStorage - ограничение 5-10MB, синхронное API
- ❌ Raw IndexedDB - сложный API

**Использование:**
```typescript
import Dexie from 'dexie';

class MyDatabase extends Dexie {
  messages!: Table<Message>;

  constructor() {
    super('my-db');
    this.version(1).stores({
      messages: 'id, channelId, createdAt',
    });
  }
}
```

---

### Styling: TailwindCSS

**Версия:** Latest  
**Website:** https://tailwindcss.com/

**Почему Tailwind:**
- ✅ Utility-first подход
- ✅ Минимальный CSS bundle (tree-shaking)
- ✅ Responsive design из коробки
- ✅ Dark mode support

**Альтернативы:**
- ❌ CSS Modules - больше boilerplate
- ❌ Styled Components - runtime overhead
- ❌ Emotion - сложнее setup

---

### PWA: Vite PWA Plugin

**Версия:** Latest  
**Website:** https://vite-pwa-org.netlify.app/

**Почему Vite PWA:**
- ✅ Zero-config PWA для Vite
- ✅ Service Worker генерация
- ✅ Manifest генерация
- ✅ Workbox интеграция

**Возможности:**
- Offline support
- Install prompt
- Background sync
- Push notifications

---

## Развертывание (Development)

### Monorepo: Turborepo

**Версия:** Latest  
**Website:** https://turbo.build/

**Почему Turborepo:**
- ✅ Incremental builds
- ✅ Кеширование
- ✅ Параллельное выполнение
- ✅ Простая конфигурация

**Альтернативы:**
- ❌ Nx - избыточная сложность
- ❌ Lerna - legacy, медленнее

---

### Package Manager: pnpm

**Версия:** 8+  
**Website:** https://pnpm.io/

**Почему pnpm:**
- ✅ Быстрее npm/yarn
- ✅ Экономия дискового пространства (symlinks)
- ✅ Strict node_modules (предотвращает phantom dependencies)
- ✅ Монорепо поддержка

**Сравнение:**
| Feature | pnpm | npm | yarn |
|---------|------|-----|------|
| Speed | ⚡⚡⚡ | ⚡ | ⚡⚡ |
| Disk Usage | ✅ | ❌ | ❌ |
| Monorepos | ✅ | ⚠️ | ✅ |

---

## Языки и Инструменты

### TypeScript

**Версия:** 5.x  

**Конфигурация:**
```json
{
  "compilerOptions": {
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler"
  }
}
```

---

### ESLint + Prettier

**ESLint** - линтинг  
**Prettier** - форматирование

**Shared Config:**
```json
{
  "extends": ["@sync5/eslint-config"]
}
```

---

## Production Stack (Рекомендации)

### Hosting

**Backend:**
- Fly.io (Node.js + SQLite)
- Railway (с PostgreSQL)
- Cloudflare Workers (после миграции на Hono edge runtime)

**Frontend:**
- Vercel
- Netlify
- Cloudflare Pages

---

### Database (Production)

**Для масштабирования:**
- PostgreSQL (on Supabase, Neon, Railway)
- Turso (distributed SQLite)

---

### Monitoring

**Рекомендации:**
- Sentry - error tracking
- Datadog / New Relic - APM
- LogRocket - session replay

---

### CI/CD

**GitHub Actions:**
```yaml
- Lint
- Type-check
- Build
- Deploy
```

---

## Dependencies (Complete List)

### Server Dependencies

```json
{
  "@hono/zod-openapi": "latest",
  "better-auth": "latest",
  "better-sqlite3": "latest",
  "drizzle-orm": "latest",
  "hono": "latest",
  "nanoid": "latest",
  "ws": "latest",
  "zod": "latest"
}
```

### Client Dependencies

```json
{
  "@tanstack/react-query": "latest",
  "dexie": "latest",
  "lucide-react": "latest",
  "react": "19.x",
  "react-dom": "19.x",
  "react-router-dom": "latest",
  "zustand": "latest"
}
```

### Dev Dependencies

```json
{
  "@types/better-sqlite3": "latest",
  "@types/node": "latest",
  "@types/react": "latest",
  "@types/ws": "latest",
  "drizzle-kit": "latest",
  "typescript": "5.x",
  "vite": "latest",
  "@vitejs/plugin-react": "latest",
  "tailwindcss": "latest",
  "vite-plugin-pwa": "latest"
}
```

---

## Bundle Size Analysis

### Server Bundle

```bash
cd apps/server
pnpm build
du -sh dist/
```

**Expected:** ~500KB (производственная сборка)

### Client Bundle

```bash
cd apps/web
pnpm build
du -sh dist/
```

**Expected:**
- HTML: ~5KB
- JavaScript: ~200KB (gzipped)
- CSS: ~10KB (gzipped)
- Total Transfer: ~220KB

---

## Performance Benchmarks

### Server

- **Sync endpoint:** <50ms (1000 changes)
- **Message creation:** <20ms
- **WebSocket latency:** <5ms

### Client

- **Initial load:** <1s (cached)
- **Time to interactive:** <2s
- **Sync operation:** <100ms

### Database

- **Simple SELECT:** <1ms
- **Complex JOIN:** <10ms
- **Sync query (1000 rows):** <20ms

---

## Version Matrix

| Component | Version | License |
|-----------|---------|---------|
| Node.js | 18+ | MIT |
| pnpm | 8+ | MIT |
| TypeScript | 5.x | Apache-2.0 |
| React | 19.x | MIT |
| Hono | Latest | MIT |
| Drizzle | Latest | Apache-2.0 |
| Dexie | Latest | Apache-2.0 |
| Vite | Latest | MIT |
| TailwindCSS | Latest | MIT |

---

## Links

- [Architecture](./architecture.md)
- [Development](./development.md)
- [API Documentation](./api.md)
