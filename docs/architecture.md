# Архитектура системы

## Общий обзор

Sync5 Chat — это full-stack приложение, построенное по принципу **local-first** с инкрементальной синхронизацией данных между клиентом и сервером.

## Диаграмма высокого уровня

```mermaid
graph TB
    subgraph "Client (Browser)"
        UI[React UI]
        TQ[TanStack Query]
        Store[Zustand Store]
        LocalDB[(Dexie IndexedDB)]
        WS_Client[WebSocket Client]
    end
    
    subgraph "Server (Node.js)"
        API[Hono REST API]
        WS_Server[WebSocket Server]
        Auth[Better-Auth]
        DB[(SQLite Database)]
        SyncEngine[Sync Engine]
    end
    
    UI --> TQ
    TQ --> Store
    TQ --> LocalDB
    Store --> LocalDB
    
    UI --REST--> API
    WS_Client --WebSocket--> WS_Server
    
    API --> Auth
    API --> DB
    API --> SyncEngine
    WS_Server --> DB
    SyncEngine --> DB
```

## Компоненты системы

### 1. Сервер (Backend)

#### 1.1 REST API (Hono)

**Ответственность:**
- Обработка CRUD операций
- Аутентификация и авторизация
- Валидация входных данных
- Генерация OpenAPI документации

**Технологии:**
- Hono - веб-фреймворк
- Zod - валидация и типизация
- Better-Auth - аутентификация

**Основные роуты:**
- `/api/auth/*` - аутентификация
- `/api/channels/*` - управление каналами
- `/api/channels/:id/messages/*` - сообщения
- `/api/sync` - синхронизация

#### 1.2 WebSocket Server

**Ответственность:**
- Real-time уведомления о новых сообщениях
- Поддержка подписок на каналы
- Heartbeat для проверки соединения

**Протокол:**
```typescript
// Аутентификация
{ type: "auth", token: string }

// Подписка на канал
{ type: "subscribe", channelId: string }

// Новое сообщение
{ 
  type: "new_message", 
  channelId: string,
  serverVersion: number,
  data: Message
}
```

#### 1.3 Sync Engine

**Ответственность:**
- Отслеживание версий записей
- Формирование ответов с изменениями
- Пагинация больших наборов изменений

**Ключевые функции:**
```typescript
// Инкремент глобальной версии
incrementServerVersion(tx): number

// Получение текущей версии
getCurrentServerVersion(): number

// Sync endpoint
GET /api/sync?since=N&channelId=X
```

#### 1.4 База данных (SQLite)

**Схема:**
- `server_version` - глобальный счетчик
- `users` - пользователи
- `sessions` - сессии Better-Auth
- `channels` - каналы
- `channel_members` - участники каналов
- `messages` - сообщения

**Особенности:**
- Все изменяемые таблицы имеют `lastWriteServerVersion`
- Soft delete через `deletedAt`
- Foreign keys с CASCADE

---

### 2. Клиент (Frontend)

#### 2.1 React UI

**Ответственность:**
- Отображение интерфейса
- Обработка пользовательских действий
- Optimistic UI

**Компоненты:**
- `SyncIndicator` - индикатор статуса синхронизации
- `ChatView` - отображение сообщений
- `ChannelList` - список каналов

#### 2.2 TanStack Query

**Ответственность:**
- Управление серверным состоянием
- Кеширование запросов
- Optimistic updates
- Автоматическая повторная попытка

**Пример:**
```typescript
const { mutate: sendMessage } = useMutation({
  mutationFn: async (content: string) => {
    // 1. Сохранить в локальную БД
    await dbService.saveMessage({ 
      ...tempMessage, 
      pendingSync: 1 
    });
    
    // 2. Отправить на сервер
    return fetch('/api/messages', { method: 'POST', ... });
  },
  onSuccess: (serverMessage) => {
    // 3. Обновить локальную БД
    await dbService.updateMessage(tempId, serverMessage);
  }
});
```

#### 2.3 Zustand Store

**Ответственность:**
- Глобальное состояние синхронизации
- Управление online/offline статусом
- Координация sync операций

**Состояние:**
```typescript
interface SyncState {
  status: 'idle' | 'syncing' | 'error' | 'offline';
  lastSyncedVersion: number;
  lastSyncedAt: number | null;
  pendingChanges: number;
  isOnline: boolean;
}
```

#### 2.4 Локальная БД (Dexie)

**Ответственность:**
- Хранение данных offline
- Индексирование для быстрого доступа
- Транзакции для консистентности

**Схема:**
```typescript
class SyncDatabase extends Dexie {
  channels: Table<LocalChannel>;
  channelMembers: Table<LocalChannelMember>;
  messages: Table<LocalMessage>;
  users: Table<LocalUser>;
  syncMetadata: Table<SyncMetadata>;
}
```

**Индексы:**
- `messages: "id, channelId, pendingSync, deleted"`
- `channels: "id, deleted, pendingSync"`

#### 2.5 WebSocket Client

**Ответственность:**
- Подключение к WebSocket серверу
- Автоматическое переподключение
- Обработка real-time событий

**Lifecycle:**
```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> Connecting: token exists
    Connecting --> Connected: auth_success
    Connecting --> Disconnected: auth_error
    Connected --> Subscribed: subscribe
    Connected --> Disconnected: connection lost
    Disconnected --> Connecting: auto-reconnect (3s)
```

---

## Data Flow

### Создание сообщения (Happy Path)

```mermaid
sequenceDiagram
    participant U as User
    participant UI as React UI
    participant TQ as TanStack Query
    participant LDB as Local DB
    participant API as Server API
    participant WS as WebSocket
    participant OtherClient as Other Clients

    U->>UI: Отправить сообщение
    UI->>TQ: sendMessage()
    TQ->>LDB: saveMessage(temp-id, pendingSync=1)
    LDB-->>UI: ✓ Saved
    Note over UI: Optimistic UI показывает сообщение
    
    TQ->>API: POST /api/messages
    API->>API: incrementServerVersion()
    API->>API: INSERT message (version=101)
    API-->>TQ: { id, version: 101, ... }
    
    API->>WS: broadcast(new_message)
    WS->>OtherClient: new_message event
    OtherClient->>OtherClient: applySyncChanges()
    
    TQ->>LDB: deleteMessage(temp-id)
    TQ->>LDB: saveMessage(server-message, pendingSync=0)
    LDB-->>UI: ✓ Updated
    Note over UI: UI обновляется с реальным ID
```

### Создание сообщения (Offline)

```mermaid
sequenceDiagram
    participant U as User
    participant UI as React UI
    participant LDB as Local DB
    participant Store as Sync Store

    U->>UI: Отправить сообщение
    UI->>LDB: saveMessage(temp-id, pendingSync=1)
    LDB-->>UI: ✓ Saved
    Note over UI: Сообщение с меткой "Sending..."
    
    UI->>Store: Попытка sync
    Store-->>UI: Network error
    Note over Store: status = 'offline'
    Note over UI: Сообщение остается pending
    
    Note over Store: Браузер: 'online' event
    Store->>Store: syncPendingMessages()
    Store->>API: POST /api/messages
    API-->>Store: { id, version: 105 }
    Store->>LDB: updateMessage()
    Note over UI: Сообщение синхронизировано
```

### Sync процесс

```mermaid
sequenceDiagram
    participant C as Client
    participant Store as Sync Store
    participant LDB as Local DB
    participant API as Server API

    C->>Store: sync()
    Store->>LDB: getLastSyncedVersion()
    LDB-->>Store: version = 100
    
    Store->>API: GET /api/sync?since=100
    API->>API: Query changes > 100
    API-->>Store: { toVersion: 150, changes: [...] }
    
    loop Для каждого изменения
        Store->>LDB: applySyncChanges()
        Note over LDB: Проверка версии<br/>Обновление если серверная версия > локальной
    end
    
    Store->>LDB: setLastSyncedVersion(150)
    Store-->>C: Sync complete
```

---

## Принятые технические решения

### 1. **Monorepo с Turborepo**

**Решение:** Использовать Turborepo для монорепозитория

**Обоснование:**
- ✅ Единая кодовая база для сервера, клиента, shared packages
- ✅ Переиспользование типов между frontend/backend
- ✅ Оптимизированные параллельные builds
- ✅ Кеширование зависимостей

**Альтернативы:**
- ❌ Separate repos - дублирование типов, сложность синхронизации
- ❌ Nx - избыточная сложность для малого проекта

---

### 2. **Hono вместо Express/Fastify**

**Решение:** Hono как веб-фреймворк

**Обоснование:**
- ✅ Легковесный (~12KB)
- ✅ Встроенная поддержка Zod OpenAPI
- ✅ Type-safe routing
- ✅ Edge runtime compatibility (Cloudflare Workers)

**Альтернативы:**
- ❌ Express - устаревший, нет native TypeScript support
- ❌ Fastify - тяжелее, сложнее для малых проектов

---

### 3. **SQLite вместо PostgreSQL/MySQL**

**Решение:** SQLite для сервера

**Обоснование:**
- ✅ Zero-config - нет отдельного DB сервера
- ✅ Single file database - легко бэкапить
- ✅ Достаточно для MVP и средних нагрузок
- ✅ Drizzle ORM полностью поддерживает

**Ограничения:**
- ⚠️ Не подходит для высоких concurrent writes
- ⚠️ Нет репликации out-of-the-box

**Миграция на PostgreSQL:**
При росте нагрузки миграция на PostgreSQL потребует только смены драйвера Drizzle:
```typescript
// Было
import { drizzle } from 'drizzle-orm/better-sqlite3';

// Станет
import { drizzle } from 'drizzle-orm/postgres-js';
```

---

### 4. **Dexie (IndexedDB) вместо SQLite WASM**

**Решение:** Dexie для локальной БД

**Обоснование:**
- ✅ Native browser API (IndexedDB)
- ✅ Отличная производительность
- ✅ Асинхронное API (не блокирует UI)
- ✅ Поддержка индексов и сложных запросов

**Альтернативы:**
- ❌ SQLite WASM (wa-sqlite) - больший bundle size (~1MB), сложнее setup
- ❌ localStorage - ограничение 5-10MB, синхронное API

---

### 5. **Last-Write-Wins (LWW) для конфликтов**

**Решение:** Простая стратегия LWW

**Обоснование:**
- ✅ Простая реализация
- ✅ Детерминированный результат
- ✅ Подходит для чатов (порядок сообщений важен меньше)

**Ограничения:**
- ⚠️ Возможна потеря данных при concurrent updates
- ⚠️ Не подходит для collaborative editing

**Будущие улучшения:**
- CRDTs для автоматического merge
- Operational Transforms для collaborative editing
- Manual conflict resolution UI

---

### 6. **Soft Delete вместо Hard Delete**

**Решение:** Все удаления через `deletedAt` timestamp

**Обоснование:**
- ✅ Синхронизация удалений на клиенты
- ✅ Возможность восстановления данных
- ✅ Audit trail

**Trade-off:**
- ⚠️ Рост размера БД
- ✅ Решается через периодическую очистку старых deleted записей

---

### 7. **WebSocket для real-time + REST для CRUD**

**Решение:** Гибридный подход

**Обоснование:**
- ✅ REST API - простота, кеширование, стандартизация
- ✅ WebSocket - мгновенные уведомления
- ✅ Fallback: если WS недоступен, polling через sync endpoint

**Альтернативы:**
- ❌ Только REST + polling - избыточный трафик
- ❌ Только WebSocket - сложность, отсутствие HTTP кеширования

---

### 8. **PWA для Offline Support**

**Решение:** Vite PWA plugin

**Обоснование:**
- ✅ Service Worker для кеширования assets
- ✅ Network-first стратегия для API
- ✅ Install prompt для добавления на домашний экран

**Стратегия кеширования:**
```typescript
runtimeCaching: [
  {
    urlPattern: /^https:\/\/localhost:4000\/api\/.*/i,
    handler: 'NetworkFirst',
    options: {
      cacheName: 'api-cache',
      networkTimeoutSeconds: 10,
    },
  },
]
```

---

## Масштабирование

### Horizontal Scaling

**Проблемы:**
1. **WebSocket connections** - sticky sessions или Redis pub/sub
2. **Server version counter** - нужен distributed counter (Redis INCR)
3. **File-based SQLite** - миграция на PostgreSQL

**Решение:**
```typescript
// Redis для distributed version counter
import Redis from 'ioredis';
const redis = new Redis();

export async function incrementServerVersion(): Promise<number> {
  return await redis.incr('server_version');
}

// Redis pub/sub для WebSocket broadcasting
redis.subscribe('sync_events');
redis.on('message', (channel, message) => {
  broadcast(JSON.parse(message));
});
```

### Оптимизации производительности

1. **Database indexing**
   ```sql
   CREATE INDEX idx_messages_version ON messages(last_write_server_version);
   CREATE INDEX idx_channel_id_version ON messages(channel_id, last_write_server_version);
   ```

2. **Batching sync requests**
   ```typescript
   // Вместо sync после каждого изменения
   const syncDebounced = debounce(sync, 5000);
   ```

3. **Compression**
   ```typescript
   // Gzip для sync response
   app.use(compress());
   ```

---

## Безопасность

### 1. **Authentication**
- Better-Auth с email/password
- Secure HTTP-only cookies
- Session expiration

### 2. **Authorization**
- Проверка channel membership перед доступом к сообщениям
- Role-based access (admin/member)

### 3. **Validation**
- Zod схемы для всех inputs
- SQL injection защита через Drizzle ORM
- XSS защита через React (escaped by default)

### 4. **Rate Limiting**
TODO: Добавить rate limiting для API endpoints

---

## Мониторинг и логирование

### Текущая реализация
- Console.log для debugging
- Браузерный DevTools для клиента

### Рекомендации для production
1. **Structured logging**
   ```typescript
   import pino from 'pino';
   const logger = pino();
   logger.info({ userId, action: 'send_message' }, 'Message sent');
   ```

2. **Метрики**
   - Sync latency
   - WebSocket connection count
   - Failed sync attempts
   - Database query performance

3. **Error tracking**
   - Sentry для client-side errors
   - CloudWatch/Datadog для server-side

---

## Ссылки

- [Sync Engine подробно](./sync-engine.md)
- [REST API](./api.md)
- [WebSocket протокол](./websocket.md)
- [Схема БД](./database.md)
