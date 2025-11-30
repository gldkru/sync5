# Sync Engine - Подробное описание

## Введение

Sync Engine — это ядро системы синхронизации данных между сервером и клиентами. Он обеспечивает:

- 📡 **Инкрементальную синхронизацию** - передача только изменений
- 📴 **Offline-first** - работа без подключения к сети
- ⚡ **Optimistic UI** - мгновенный отклик интерфейса
- 🔄 **Conflict Resolution** - автоматическое разрешение конфликтов

---

## Архитектура Sync Engine

```mermaid
graph LR
    subgraph "Client"
        A[Local DB<br/>version: 100]
        B[Sync Store]
    end

    subgraph "Server"
        C[Server Version<br/>counter: 150]
        D[Database]
    end

    B -->|"GET /sync?since=100"| C
    C -->|Query changes > 100| D
    D -->|changes 101-150| C
    C -->|"{ toVersion: 150,<br/>changes: [...] }"| B
    B -->|Apply changes| A
    A -.->|Update version| B
```

---

## Компоненты Sync Engine

### 1. Server Version Counter

**Назначение:** Глобальный монотонно возрастающий счетчик для всех изменений в системе.

**Таблица:**

```sql
CREATE TABLE server_version (
  id INTEGER PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0
);

INSERT INTO server_version (id, version) VALUES (1, 0);
```

**API:**

```typescript
// Инкремент версии (в транзакции!)
export function incrementServerVersion(tx: any): number {
  const result = tx
    .update(serverVersion)
    .set({ version: sql`version + 1` })
    .where(eq(serverVersion.id, 1))
    .returning({ version: serverVersion.version })
    .get();
  return result.version;
}

// Чтение текущей версии
export function getCurrentServerVersion(): number {
  const result = db
    .select()
    .from(serverVersion)
    .where(eq(serverVersion.id, 1))
    .get();
  return result?.version ?? 0;
}
```

**Использование:**

```typescript
// При создании сообщения
const serverVer = incrementServerVersion(tx);

await tx.insert(messages).values({
  id: messageId,
  content: "Hello!",
  lastWriteServerVersion: serverVer, // Записываем текущую версию
  // ...
});
```

---

### 2. Last Write Server Version

**Назначение:** Каждая запись хранит версию, на которой она была последний раз изменена.

**Схема:**

```typescript
export const messages = sqliteTable("messages", {
  id: text("id").primaryKey(),
  content: text("content").notNull(),
  // ...
  lastWriteServerVersion: integer("last_write_server_version")
    .notNull()
    .default(0),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});
```

**Принцип работы:**

```mermaid
sequenceDiagram
    participant API
    participant DB
    participant VersionCounter

    API->>VersionCounter: incrementServerVersion()
    VersionCounter-->>API: version = 101
    API->>DB: INSERT message<br/>(lastWriteServerVersion: 101)
    DB-->>API: ✓ Created
```

---

### 3. Sync Endpoint

**Endpoint:** `GET /api/sync?since={version}&channelId={id}`

**Параметры:**

- `since` (опциональный, default: `0`) - версия, с которой запрашиваются изменения
- `channelId` (опциональный) - фильтрация по конкретному каналу

**Ответ:**

```typescript
interface SyncResponse {
  toVersion: number; // Версия, до которой синхронизированы данные
  changes: SyncChange[]; // Массив изменений
  hasMore?: boolean; // Есть ли еще изменения (пагинация)
}

interface SyncChange {
  entity: "channel" | "channel_member" | "message" | "user";
  recordId: string;
  data: Record<string, unknown>;
  deleted: boolean; // true если запись удалена
}
```

**Пример ответа:**

```json
{
  "toVersion": 150,
  "changes": [
    {
      "entity": "message",
      "recordId": "msg_123",
      "data": {
        "id": "msg_123",
        "content": "Hello!",
        "channelId": "ch_1",
        "userId": "user_1",
        "lastWriteServerVersion": 145,
        "createdAt": "2024-01-01T10:00:00Z"
      },
      "deleted": false
    },
    {
      "entity": "message",
      "recordId": "msg_456",
      "data": {
        "id": "msg_456",
        "lastWriteServerVersion": 148
      },
      "deleted": true
    }
  ],
  "hasMore": false
}
```

---

### 4. Client Sync Logic

**Файл:** `apps/web/src/stores/sync.ts`

**Процесс синхронизации:**

```typescript
async function sync(channelId?: string) {
  // 1. Получить текущую локальную версию
  const lastSyncedVersion = await dbService.getLastSyncedVersion();
  // lastSyncedVersion = 100

  // 2. Синхронизировать pending изменения клиента
  await syncPendingChannels();
  await syncPendingMessages();

  // 3. Запросить изменения с сервера
  let hasMore = true;
  let currentSince = lastSyncedVersion;

  while (hasMore) {
    const response = await fetch(
      `/api/sync?since=${currentSince}&channelId=${channelId || ""}`
    );
    const {
      toVersion,
      changes,
      hasMore: serverHasMore,
    } = await response.json();

    // 4. Применить изменения к локальной БД
    await dbService.applySyncChanges(changes);

    // 5. Обновить lastSyncedVersion
    await dbService.setLastSyncedVersion(toVersion);

    // 6. Продолжить если есть еще изменения
    currentSince = toVersion;
    hasMore = !!serverHasMore;
  }
}
```

---

## Sync Flow (подробно)

### Сценарий 1: Создание сообщения (Online)

**Шаги:**

1. **Пользователь отправляет сообщение**

   ```typescript
   sendMessage("Hello!");
   ```

2. **Optimistic UI - сохранение в локальную БД**

   ```typescript
   const tempId = `temp-${Date.now()}`;
   await dbService.saveMessage({
     id: tempId,
     content: "Hello!",
     channelId,
     userId,
     pendingSync: 1, // Флаг ожидания синхронизации
     createdAt: new Date().toISOString(),
     lastWriteServerVersion: 0, // Локальная версия
   });
   ```

3. **UI немедленно показывает сообщение**
   - Пользователь видит сообщение мгновенно
   - Индикатор "Sending..."

4. **Отправка на сервер**

   ```typescript
   const response = await fetch("/api/channels/ch1/messages", {
     method: "POST",
     body: JSON.stringify({ content: "Hello!" }),
   });
   const serverMessage = await response.json();
   // { id: "msg_xyz", lastWriteServerVersion: 101, ... }
   ```

5. **Сервер обрабатывает запрос**

   ```typescript
   // В транзакции:
   const serverVer = incrementServerVersion(tx); // 100 -> 101

   const [message] = await tx
     .insert(messages)
     .values({
       id: nanoid(),
       content: "Hello!",
       lastWriteServerVersion: serverVer, // 101
       // ...
     })
     .returning();

   // WebSocket broadcast другим клиентам
   broadcast({ type: "new_message", data: message });
   ```

6. **Обновление локальной БД с серверными данными**

   ```typescript
   // Удаляем временное сообщение
   await dbService.deleteMessage(tempId);

   // Сохраняем серверное
   await dbService.saveMessage({
     ...serverMessage,
     pendingSync: 0, // Синхронизировано
   });
   ```

7. **UI обновляется**
   - Temporary ID заменен на серверный
   - Индикатор "Sending..." исчезает

---

### Сценарий 2: Создание сообщения (Offline)

**Шаги:**

1. **Пользователь отправляет сообщение offline**

   ```typescript
   sendMessage("Hello from offline!");
   ```

2. **Сохранение в локальную БД**

   ```typescript
   await dbService.saveMessage({
     id: `temp-${Date.now()}`,
     content: "Hello from offline!",
     pendingSync: 1, // Ожидает синхронизации
     // ...
   });
   ```

3. **UI показывает с индикатором pending**
   - Сообщение видно пользователю
   - Иконка "Waiting to send..."

4. **Попытка отправки fail**

   ```typescript
   try {
     await fetch('/api/messages', { ... });
   } catch (error) {
     // Network error
     // Сообщение остается с pendingSync=1
   }
   ```

5. **Браузер возвращается online**

   ```typescript
   window.addEventListener("online", () => {
     sync(); // Автоматически вызывается
   });
   ```

6. **syncPendingMessages**

   ```typescript
   const pendingMessages = await dbService.getPendingMessages();
   // [{ id: "temp-123", content: "Hello from offline!", pendingSync: 1 }]

   for (const msg of pendingMessages) {
     const response = await fetch("/api/messages", {
       method: "POST",
       body: JSON.stringify({ content: msg.content }),
     });

     const serverMessage = await response.json();

     // Заменяем temporary на серверное
     await dbService.deleteMessage(msg.id);
     await dbService.saveMessage({
       ...serverMessage,
       pendingSync: 0,
     });
   }
   ```

7. **UI обновляется**
   - Temporary сообщение заменено
   - Индикатор исчезает

---

### Сценарий 3: Получение изменений от других пользователей

**Шаги:**

1. **Другой пользователь отправляет сообщение**
   - Server version: 100 -> 101

2. **WebSocket уведомление (Real-time путь)**

   ```typescript
   // Клиент получает через WebSocket
   {
     type: "new_message",
     channelId: "ch_1",
     serverVersion: 101,
     data: { id: "msg_abc", content: "Hi!", ... }
   }
   ```

3. **Обработка WebSocket события**

   ```typescript
   case "new_message": {
     const change = {
       entity: "message",
       recordId: data.id,
       data: data,
       deleted: false,
     };
     await applySyncChanges([change]);
   }
   ```

4. **Применение к локальной БД**

   ```typescript
   const existing = await db.messages.get(recordId);

   if (
     !existing ||
     data.lastWriteServerVersion > existing.lastWriteServerVersion
   ) {
     await db.messages.put({
       ...data,
       pendingSync: 0,
     });
   }
   ```

5. **UI автоматически обновляется**
   - TanStack Query рефетчит данные
   - Новое сообщение появляется в чате

**Fallback (если WebSocket недоступен):**

Периодический polling через sync:

```typescript
setInterval(async () => {
  if (!isWebSocketConnected) {
    await sync();
  }
}, 10000); // Каждые 10 секунд
```

---

## Conflict Resolution

### Стратегия: Last-Write-Wins (LWW)

**Принцип:** Побеждает запись с большей `lastWriteServerVersion`.

**Реализация:**

```typescript
async function applySyncChanges(changes: SyncChange[]) {
  for (const change of changes) {
    const existing = await db.messages.get(change.recordId);

    // Применяем только если серверная версия новее
    if (
      !existing ||
      change.data.lastWriteServerVersion > existing.lastWriteServerVersion
    ) {
      if (change.deleted) {
        // Пометить как удаленное
        await db.messages.update(change.recordId, {
          deleted: true,
          lastWriteServerVersion: change.data.lastWriteServerVersion,
        });
      } else {
        // Обновить/создать запись
        await db.messages.put({
          ...change.data,
          deleted: false,
        });
      }
    } else {
      console.log("Skipping outdated change:", change.recordId);
    }
  }
}
```

**Пример конфликта:**

```mermaid
sequenceDiagram
    participant ClientA
    participant Server
    participant ClientB

    Note over ClientA,ClientB: Оба редактируют message "msg_1"

    ClientA->>Server: PATCH msg_1 content="A's edit"
    Server->>Server: version 100 -> 101
    Note over Server: msg_1.version = 101<br/>msg_1.content = "A's edit"

    ClientB->>Server: PATCH msg_1 content="B's edit"
    Server->>Server: version 101 -> 102
    Note over Server: msg_1.version = 102<br/>msg_1.content = "B's edit"

    ClientA->>Server: GET /sync?since=100
    Server-->>ClientA: msg_1 (version=102, content="B's edit")
    Note over ClientA: A's edit перезаписан!
```

**Проблема:** A's edit потерян.

**Возможные улучшения:**

1. **Optimistic Locking**

   ```typescript
   // Клиент отправляет expectedVersion
   PATCH /messages/msg_1 {
     content: "A's edit",
     expectedVersion: 100
   }

   // Сервер проверяет
   if (currentVersion !== expectedVersion) {
     return 409 Conflict;
   }
   ```

2. **CRDT (Conflict-free Replicated Data Types)**
   - Автоматический merge конфликтующих изменений
   - Используется в Google Docs, Figma

3. **Manual Resolution UI**
   - Показать пользователю обе версии
   - Позволить выбрать

---

## Пагинация

**Проблема:** При большом количестве изменений (10K+) ответ sync может быть огромным.

**Решение:** Ограничение количества изменений в одном ответе.

**Реализация:**

```typescript
const limit = 1000;
const hasMore = changes.length > limit;
const paginatedChanges = changes.slice(0, limit);

const lastChangeVersion =
  paginatedChanges.length > 0
    ? paginatedChanges[paginatedChanges.length - 1].data.lastWriteServerVersion
    : currentVersion;

return {
  toVersion: hasMore ? lastChangeVersion : currentVersion,
  changes: paginatedChanges,
  hasMore,
};
```

**Клиент обрабатывает пагинацию:**

```typescript
let hasMore = true;
let currentSince = lastSyncedVersion;

while (hasMore) {
  const {
    toVersion,
    changes,
    hasMore: serverHasMore,
  } = await fetchSync(currentSince);

  await applySyncChanges(changes);
  await setLastSyncedVersion(toVersion);

  currentSince = toVersion;
  hasMore = !!serverHasMore;
}
```

---

## Оптимизации

### 1. Индексирование

**Критические индексы:**

```sql
-- Для быстрого поиска изменений
CREATE INDEX idx_messages_last_write
  ON messages(last_write_server_version);

-- Для фильтрации по каналу + версии
CREATE INDEX idx_messages_channel_write
  ON messages(channel_id, last_write_server_version);

-- Для мягкого удаления
CREATE INDEX idx_messages_deleted
  ON messages(deleted_at) WHERE deleted_at IS NOT NULL;
```

### 2. Batching

**Проблема:** Частые sync запросы создают нагрузку.

**Решение:** Debounce sync вызовов.

```typescript
const syncDebounced = debounce(sync, 5000);

// Вместо немедленного sync
onChange(() => sync());

// Используем debounced версию
onChange(() => syncDebounced());
```

### 3. Compression

**Проблема:** Большие sync responses потребляют трафик.

**Решение:** Gzip compression.

```typescript
import { compress } from "hono/compress";

app.use("/api/sync", compress());
```

### 4. Selective Sync

**Проблема:** Синхронизация всех каналов медленная.

**Решение:** Sync только активных каналов.

```typescript
// Sync только текущего канала
sync(currentChannelId);

// При переключении канала
onChannelChange((newChannelId) => {
  sync(newChannelId);
});
```

---

## Edge Cases и их обработка

### 1. Concurrent Updates

**Проблема:** Два клиента редактируют одну запись одновременно.

**Решение:** LWW, последнее изменение побеждает.

### 2. Offline Deletion

**Проблема:**

1. Клиент A offline, создает сообщение (temp ID)
2. Клиент B online, видит это сообщение? Нет
3. Клиент A возвращается online, синхронизирует

**Решение:** Pending записи локальны, не видны другим до sync.

### 3. Version Gaps

**Проблема:**

1. Клиент синхронизирован до версии 100
2. Запрос `/sync?since=100` возвращает изменения 105-110
3. Изменения 101-104 потеряны?

**Решение:** Сервер всегда возвращает ВСЕ изменения > since, без пропусков.

### 4. Clock Skew

**Проблема:** Серверное время и клиентское время различаются.

**Решение:** Использовать server version (логическое время), а не timestamps.

---

## Детали реализации (Server)

### Уникальные версии в транзакциях

Каждая запись в транзакции получает **уникальную версию**:

```typescript
// При создании канала
const result = db.transaction((tx) => {
  const channelVer = incrementServerVersion(tx); // v100
  const [channel] = tx.insert(channels).values({
    lastWriteServerVersion: channelVer,
    // ...
  });

  const memberVer = incrementServerVersion(tx); // v101
  tx.insert(channelMembers).values({
    lastWriteServerVersion: memberVer,
    // ...
  });

  return { channel, serverVer: memberVer };
});
```

**Почему:** Если записи имеют одинаковую версию, возможна потеря данных при sync:

- `toVersion=100` после первого sync
- Следующий sync с `since=100` и фильтром `>100` пропустит записи с version=100

### Пагинация без per-entity limits

Сервер запрашивает изменения **без лимитов на каждую сущность**, применяя **общий лимит после объединения**:

```typescript
// Запросы без .limit() для каждой сущности
const changedChannels = await db.select()...orderBy(desc(lastWriteServerVersion));
const changedMembers = await db.select()...orderBy(desc(lastWriteServerVersion));
const changedMessages = await db.select()...orderBy(desc(lastWriteServerVersion));

// Объединение и сортировка
changes.sort((a, b) => aVersion - bVersion); // ASC по версии

// Общий лимит
const limit = 1000;
const paginatedChanges = changes.slice(0, limit);
```

**Почему:** Per-entity limits могут привести к потере данных (800 channels + 800 members + 800 messages = 2400 → обрезка до 1000).

### Фильтрация сообщений по joinedAt

Пользователь получает через `/api/sync` только сообщения, **созданные после его вступления** в канал:

```typescript
const changedMessages = await db
  .select(...)
  .from(messages)
  .innerJoin(users, eq(users.id, messages.userId))
  .innerJoin(
    channelMembers,
    and(
      eq(channelMembers.channelId, messages.channelId),
      eq(channelMembers.userId, user.id), // Текущий пользователь
      isNull(channelMembers.deletedAt)
    )
  )
  .where(
    and(
      gt(messages.lastWriteServerVersion, sinceVersion),
      gte(messages.createdAt, channelMembers.joinedAt) // Фильтр по joinedAt
    )
  );
```

**Почему:** Sync должен возвращать только данные, к которым пользователь имеет доступ. История канала до вступления загружается отдельно через `GET /api/channels/:id/messages`.

---

## Мониторинг и Debugging

### Метрики для отслеживания

1. **Sync Latency**

   ```typescript
   const startTime = Date.now();
   await sync();
   const latency = Date.now() - startTime;
   metrics.record("sync.latency", latency);
   ```

2. **Failed Syncs**

   ```typescript
   try {
     await sync();
   } catch (error) {
     metrics.increment("sync.failed");
   }
   ```

3. **Pending Changes**
   ```typescript
   const pendingCount = await dbService.countPendingMessages();
   metrics.gauge("sync.pending_changes", pendingCount);
   ```

### Logging

```typescript
console.log("[Sync] Starting sync", {
  lastSyncedVersion,
  timestamp: Date.now(),
});

console.log("[Sync] Received changes", {
  toVersion,
  changesCount: changes.length,
  hasMore,
});

console.log("[Sync] Applied changes", {
  applied: changes.length,
  skipped: skippedCount,
});
```

---

## Тестирование Sync Engine

### Unit Tests

```typescript
describe("incrementServerVersion", () => {
  it("should increment version atomically", async () => {
    const version1 = incrementServerVersion(tx);
    const version2 = incrementServerVersion(tx);
    expect(version2).toBe(version1 + 1);
  });
});

describe("applySyncChanges", () => {
  it("should skip outdated changes", async () => {
    await db.messages.put({ id: "msg1", lastWriteServerVersion: 100 });

    await applySyncChanges([
      { recordId: "msg1", data: { lastWriteServerVersion: 50 } },
    ]);

    const msg = await db.messages.get("msg1");
    expect(msg.lastWriteServerVersion).toBe(100); // Не изменилось
  });
});
```

### Integration Tests

```typescript
it("should sync changes from server", async () => {
  // Setup: создать сообщение на сервере
  await fetch("/api/messages", {
    method: "POST",
    body: JSON.stringify({ content: "Test" }),
  });

  // Act: синхронизировать
  await sync();

  // Assert: сообщение появилось локально
  const messages = await dbService.getMessagesByChannel(channelId);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("Test");
});
```

### E2E Tests

```typescript
it("should sync between two clients in real-time", async () => {
  // Client A отправляет сообщение
  await clientA.sendMessage("Hello");

  // Client B получает через WebSocket
  await waitFor(() => {
    const messages = clientB.getMessages();
    expect(messages).toContainEqual(
      expect.objectContaining({ content: "Hello" })
    );
  });
});
```

---

## Будущие улучшения

1. **Delta Sync** - передавать только измененные поля
2. **CRDT** - автоматическое разрешение конфликтов
3. **Vector Clocks** - более точное отслеживание каузальности
4. **Compression** - сжатие данных
5. **Retry Queue** - автоматические повторы failed операций
6. **Conflict Resolution UI** - ручное разрешение конфликтов

---

## Ссылки

- [Архитектура системы](./architecture.md)
- [REST API](./api.md)
- [Локальная БД](./local-database.md)
- [Code Review](./review.md)
