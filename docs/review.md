# Sync Engine - Анализ реализации и найденные проблемы

## Обзор

Проведен детальный анализ реализации sync engine для многопользовательского чата. Ниже приведены выявленные ошибки, неучтенные edge cases и рекомендации по улучшению.

---

## 🔴 Критические проблемы

### 1. **Race Condition в incrementServerVersion**

**Файл:** [apps/server/src/db/index.ts](file:///Users/kirill/Apps/tests/sync5/apps/server/src/db/index.ts)

**Проблема:**

```typescript
export function incrementServerVersion(tx?: any): number {
  const database = tx || db;
  const result = database
    .update(serverVersion)
    .set({ version: sql`version + 1` })
    .where(eq(serverVersion.id, 1))
    .returning({ version: serverVersion.version })
    .get();
  return result?.version ?? 0;
}
```

**Edge case:** При параллельных запросах (concurrent writes) без транзакций возможно:

- Две операции получат одинаковую версию
- Нарушение монотонности версий
- Потеря изменений при синхронизации

**Пример:**

```
Request A: UPDATE message SET version=100 (получает версию 100)
Request B: UPDATE channel SET version=100 (также получает версию 100)
// Клиент синхронизирует до 100, теряя одно из изменений
```

**Решение:**

```typescript
// Использовать транзакции ВСЕГДА
export function incrementServerVersion(tx: any): number {
  // Убрать fallback на db, требовать транзакцию
  if (!tx) {
    throw new Error(
      "incrementServerVersion must be called within a transaction"
    );
  }
  // Добавить SERIALIZABLE isolation level
  const result = tx
    .update(serverVersion)
    .set({ version: sql`version + 1` })
    .where(eq(serverVersion.id, 1))
    .returning({ version: serverVersion.version })
    .get();
  return result?.version ?? 0;
}
```

---

### 2. **Создание канала без транзакции для channel member**

**Файл:** [apps/server/src/routes/channels.ts:186-213](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/channels.ts#L186-L213)

**Проблема:**

```typescript
const channel = await db.transaction(async (tx) => {
  const serverVer = incrementServerVersion(tx);

  await tx.insert(channels).values({
    lastWriteServerVersion: serverVer,
    // ...
  });

  // Создание channel member с ТОЖЕ САМОЙ ВЕРСИЕЙ!
  await tx.insert(channelMembers).values({
    lastWriteServerVersion: serverVer, // ❌ Должна быть другая версия
  });
});
```

**Edge case:**

- Channel и channel_member имеют одинаковый `lastWriteServerVersion`
- При синхронизации с `since=serverVer` клиент получит только один из них
- Пользователь увидит канал, но не будет в нем участником (или наоборот)

**Решение:**

```typescript
const channel = await db.transaction(async (tx) => {
  // Первая версия для канала
  const channelVersion = incrementServerVersion(tx);
  const [newChannel] = await tx.insert(channels).values({
    lastWriteServerVersion: channelVersion,
    // ...
  });

  // Вторая версия для участника
  const memberVersion = incrementServerVersion(tx);
  await tx.insert(channelMembers).values({
    lastWriteServerVersion: memberVersion,
    // ...
  });

  return newChannel;
});
```

---

### 3. **Soft delete не обновляет версию каскадно**

**Файл:** [apps/server/src/routes/channels.ts:354-373](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/channels.ts#L354-L373)

**Проблема:**

```typescript
const [channel] = await db
  .update(channels)
  .set({
    deletedAt: now,
    lastWriteServerVersion: serverVer,
  })
  .where(and(eq(channels.id, id), isNull(channels.deletedAt)))
  .returning();
```

При удалении канала НЕ удаляются связанные:

- `channel_members` (все участники)
- `messages` (все сообщения)

**Edge case:**

1. Удаляется канал (версия 100)
2. Клиент A синхронизируется до версии 100
3. Клиент A видит удаленный канал, но все сообщения остались
4. UI показывает пустой канал с участниками

**Решение:**

```typescript
app.openapi(deleteChannelRoute, async (c) => {
  await db.transaction(async (tx) => {
    const channelVersion = incrementServerVersion(tx);

    // Удаляем канал
    await tx.update(channels).set({
      deletedAt: now,
      updatedAt: now,
      lastWriteServerVersion: channelVersion,
    });

    // Удаляем всех участников
    const memberVersion = incrementServerVersion(tx);
    await tx
      .update(channelMembers)
      .set({
        deletedAt: now,
        lastWriteServerVersion: memberVersion,
      })
      .where(eq(channelMembers.channelId, id));

    // Удаляем все сообщения
    const messageVersion = incrementServerVersion(tx);
    await tx
      .update(messages)
      .set({
        deletedAt: now,
        updatedAt: now,
        lastWriteServerVersion: messageVersion,
      })
      .where(eq(messages.channelId, id));
  });
});
```

---

### 4. **Отсутствие проверки прав доступа в sync endpoint**

**Файл:** [apps/server/src/routes/sync.ts:52-224](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/sync.ts#L52-L224)

**Проблема:**

```typescript
// Fetch changed messages (only for ACTIVE memberships)
if (targetActiveChannelIds.length > 0) {
  const changedMessages = await db
    .select(/* ... */)
    .from(messages)
    .where(
      and(
        inArray(messages.channelId, targetActiveChannelIds),
        gt(messages.lastWriteServerVersion, sinceVersion)
      )
    );
}
```

**Edge case:**

1. Пользователь был участником канала с версии 100 до версии 200
2. На версии 150 было создано сообщение
3. На версии 200 пользователя удалили
4. Пользователь синхронизируется с версии 100
5. Он НЕ получит сообщение версии 150, хотя имел к нему доступ в прошлом

**Обратная проблема:**

1. Пользователь присоединился к каналу на версии 200
2. В канале есть сообщения с версии 50-199
3. Пользователь синхронизируется с версии 0
4. Он получит ВСЕ сообщения, включая те, которые были до его присоединения

**Решение:** Сложная задача, требует:

- Хранить `joinedAt` timestamp для channel_member
- В sync endpoint фильтровать сообщения по `message.createdAt >= member.joinedAt`
- Или использовать snapshot-based sync вместо log-based

---

## 🟠 Важные проблемы

### 5. **Pagination в sync не сохраняет порядок операций**

**Файл:** [apps/server/src/routes/sync.ts:199-217](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/sync.ts#L199-L217)

**Проблема:**

```typescript
// Sort changes by server version
changes.sort(
  (a, b) =>
    (a.data.lastWriteServerVersion as number) -
    (b.data.lastWriteServerVersion as number)
);

const limit = 1000;
const hasMore = changes.length > limit;
const paginatedChanges = changes.slice(0, limit);
```

Сортировка происходит ПОСЛЕ получения всех изменений, но limit применяется к уже отсортированным.

**Edge case:**

1. В БД 5000 изменений (версии 1-5000)
2. Клиент запрашивает sync с версии 0
3. Query выбирает все 5000 записей в память
4. Сортирует их (overhead)
5. Возвращает первые 1000

**Проблема производительности:** При большом количестве изменений (10K+) это приведет к:

- Загрузке всех записей в память
- Slow queries
- OOM на сервере

**Решение:**

```typescript
// Использовать ORDER BY в SQL запросах
const changedMessages = await db
  .select(/* ... */)
  .from(messages)
  .where(/* ... */)
  .orderBy(messages.lastWriteServerVersion) // ← Добавить ORDER BY
  .limit(1000); // ← Применить LIMIT в SQL
```

---

### 6. **WebSocket broadcast не учитывает создателя сообщения**

**Файл:** [apps/server/src/routes/messages.ts:205-211](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/messages.ts#L205-L211)

**Проблема:**

```typescript
broadcast({
  type: "new_message",
  channelId,
  serverVersion: serverVer,
  data: response,
});
// ❌ Нет excludeUserId!
```

**Edge case:**

1. Пользователь A отправляет сообщение
2. Сервер создает запись (версия 100)
3. Broadcast отправляет новое сообщение ВСЕМ, включая пользователя A
4. У пользователя A уже есть pending сообщение в локальной БД
5. WebSocket создает дубликат

**Решение:**

```typescript
const user = c.get("user");

broadcast(
  {
    type: "new_message",
    channelId,
    serverVersion: serverVer,
    data: response,
  },
  user.id // ← Исключить создателя
);
```

---

### 7. **Нет обработки конкурентных обновлений на клиенте**

**Файл:** [apps/web/src/lib/dexie-db-service.ts:162-190](file:///Users/kirill/Apps/tests/sync5/apps/web/src/lib/dexie-db-service.ts#L162-L190)

**Проблема:**

```typescript
case "message": {
  const existing = await db.messages.get(recordId);
  if (existing?.pendingSync === 1 && !deleted) {
    if (
      (data.lastWriteServerVersion as number) <=
      existing.lastWriteServerVersion
    ) {
      continue;  // ← Пропускаем серверное обновление
    }
  }
  // ...
}
```

**Edge case:**

1. Пользователь A редактирует сообщение offline (pendingSync=1, localVersion=0)
2. Пользователь B редактирует то же сообщение online (serverVersion=100)
3. Пользователь A подключается к сети
4. Sync получает версию 100 от сервера
5. Логика видит pendingSync=1 и localVersion=0 < serverVersion=100
6. Применяет серверную версию, ТЕРЯЯ локальные изменения пользователя A
7. Затем syncPendingMessages отправляет старую версию, перезаписывая изменения B

**Решение:** Требуется conflict resolution стратегия:

```typescript
if (existing?.pendingSync === 1 && !deleted) {
  // Конфликт: есть локальные и серверные изменения
  // Опции:
  // 1. Показать UI для выбора версии
  // 2. Merge изменений (если возможно)
  // 3. Last-Write-Wins с предупреждением пользователя

  console.warn("[CONFLICT] Local and server changes detected for:", recordId);
  // Для демонстрации: сохраняем конфликтующие версии
  await db.conflicts.put({
    recordId,
    localVersion: existing,
    serverVersion: data,
    timestamp: Date.now(),
  });
}
```

---

### 8. **Отсутствие дедупликации в WebSocket обработчике**

**Файл:** [apps/web/src/hooks/useWebSocket.ts:81-95](file:///Users/kirill/Apps/tests/sync5/apps/web/src/hooks/useWebSocket.ts#L81-L95)

**Проблема:**

```typescript
case "new_message": {
  if (message.data && message.channelId) {
    const change = {
      entity: "message" as const,
      recordId: (message.data as { id: string }).id,
      data: message.data as Record<string, unknown>,
      deleted: message.type === "message_deleted",
    };
    await applySyncChanges([change]);
    // ❌ Нет проверки на дубликаты
  }
  break;
}
```

**Edge case:**

1. Сервер отправляет WebSocket уведомление (версия 100)
2. Клиент обрабатывает и сохраняет в БД
3. Сетевой lag вызывает повторную отправку того же WebSocket сообщения
4. Клиент СНОВА применяет то же изменение
5. Возможны дубликаты или несогласованность UI

**Решение:**

```typescript
// В applySyncChanges добавить проверку версии
if (
  !existing ||
  (data.lastWriteServerVersion as number) > existing.lastWriteServerVersion
) {
  await db.messages.put({
    /* ... */
  });
} else {
  console.log("[WS] Ignoring duplicate/outdated message:", recordId);
}
```

---

## 🟡 Средние проблемы

### 9. **getCurrentServerVersion не использует транзакцию**

**Файл:** [apps/server/src/db/index.ts:18-22](file:///Users/kirill/Apps/tests/sync5/apps/server/src/db/index.ts#L18-L22)

**Проблема:**

```typescript
export function getCurrentServerVersion(): number {
  const result = db
    .select()
    .from(serverVersion)
    .where(eq(serverVersion.id, 1))
    .get();
  return result?.version ?? 0;
}
```

**Edge case:**

1. Клиент вызывает `/api/sync?since=100`
2. getCurrentServerVersion() читает версию 150
3. В этот момент другой запрос инкрементирует до 151
4. Sync возвращает `toVersion: 150`, но изменения версии 151 уже в БД
5. Следующий sync с `since=150` снова получит изменения версии 151 (дубликаты)

**Решение:** Использовать транзакцию или Repeatable Read isolation:

```typescript
export function getCurrentServerVersionInTx(tx: any): number {
  const result = tx
    .select()
    .from(serverVersion)
    .where(eq(serverVersion.id, 1))
    .get();
  return result?.version ?? 0;
}
```

---

### 10. **Sync endpoint не использует курсорную пагинацию**

**Файл:** [apps/server/src/routes/sync.ts:206-217](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/sync.ts#L206-L217)

**Проблема:**

```typescript
const limit = 1000;
const hasMore = changes.length > limit;
const paginatedChanges = changes.slice(0, limit);
```

Текущий подход:

- Делает 3 отдельных запроса (channels, members, messages)
- Объединяет результаты в памяти
- Сортирует
- Применяет limit

**Edge case:**

1. У пользователя есть 2000 изменений:
   - 500 channels (версии 1-500)
   - 500 members (версии 501-1000)
   - 1000 messages (версии 1001-2000)
2. Sync возвращает: channels[1-500] + members[501-1000] = 1000 записей
3. hasMore=true, toVersion=1000
4. Следующий sync вернет messages[1001-2000], пропустив правильную хронологию

**Решение:** Использовать UNION ALL с ORDER BY:

```sql
(SELECT 'channel' as entity, * FROM channels WHERE last_write > ?)
UNION ALL
(SELECT 'member' as entity, * FROM channel_members WHERE last_write > ?)
UNION ALL
(SELECT 'message' as entity, * FROM messages WHERE last_write > ?)
ORDER BY last_write_server_version ASC
LIMIT 1000
```

---

### 11. **Нет механизма retry для failed sync операций**

**Файл:** [apps/web/src/stores/sync.ts:231-302](file:///Users/kirill/Apps/tests/sync5/apps/web/src/stores/sync.ts#L231-L302)

**Проблема:**

```typescript
for (const message of pendingMessages) {
  try {
    const response = await fetch(/* ... */);
    if (response.ok) {
      // success
    } else {
      console.error("Failed to sync message");
      // ❌ Сообщение остается в pendingSync=1 навсегда
    }
  } catch (error) {
    console.error("Failed to sync message:", error);
    // ❌ Нет retry логики
  }
}
```

**Edge case:**

1. Сеть временно недоступна
2. 10 pending сообщений пытаются синхронизироваться
3. Первые 3 успешны, остальные 7 fail
4. Пользователь закрывает приложение
5. При следующем запуске 7 сообщений остались pending
6. Но порядок может быть нарушен (3 успешных имеют серверные ID, 7 - локальные)

**Решение:**

```typescript
// Добавить поле retryCount
interface LocalMessage {
  // ...
  pendingSync: number;
  retryCount?: number;
  lastRetryAt?: number;
}

// Retry с exponential backoff
const MAX_RETRIES = 3;
for (const message of pendingMessages) {
  if ((message.retryCount ?? 0) >= MAX_RETRIES) {
    // Переместить в failed queue для ручной обработки
    await db.failedMessages.put(message);
    await db.messages.delete(message.id);
    continue;
  }

  try {
    // sync logic
  } catch {
    await db.messages.update(message.id, {
      retryCount: (message.retryCount ?? 0) + 1,
      lastRetryAt: Date.now(),
    });
  }
}
```

---

### 12. **WebSocket reconnect не учитывает пропущенные события**

**Файл:** [apps/web/src/hooks/useWebSocket.ts:107-121](file:///Users/kirill/Apps/tests/sync5/apps/web/src/hooks/useWebSocket.ts#L107-L121)

**Проблема:**

```typescript
ws.onclose = () => {
  console.log("WebSocket disconnected");
  setIsConnected(false);
  wsRef.current = null;

  reconnectTimeoutRef.current = window.setTimeout(() => {
    connectRef.current();
    // Trigger sync after reconnect attempt
    sync().catch((err) => console.error("[WS] Auto-sync failed:", err));
  }, 3000);
};
```

**Edge case:**

1. WebSocket соединение обрывается на 10 секунд
2. За это время создаются 5 новых сообщений
3. Broadcast пытается отправить, но клиент offline
4. Через 3 секунды происходит reconnect
5. Вызывается sync(), который подтягивает изменения
6. НО: если sync вызывался ранее и lastSyncedVersion=100, а новые сообщения имеют версии 101-105
7. Если между disconnect и reconnect прошло мало времени, sync может не вызваться из-за guard

**Решение:**

```typescript
// Сохранять timestamp последнего WS disconnect
let lastDisconnectAt: number | null = null;

ws.onclose = () => {
  lastDisconnectAt = Date.now();
  // ...
  reconnectTimeoutRef.current = window.setTimeout(async () => {
    connectRef.current();

    // Всегда синхронизироваться после переподключения
    if (lastDisconnectAt) {
      const downtime = Date.now() - lastDisconnectAt;
      console.log(`[WS] Reconnected after ${downtime}ms, syncing...`);
      await sync();
      lastDisconnectAt = null;
    }
  }, 3000);
};
```

---

## 🟢 Мелкие проблемы и улучшения

### 13. **Отсутствие индексов на lastWriteServerVersion**

**Файл:** [apps/server/src/db/schema.ts](file:///Users/kirill/Apps/tests/sync5/apps/server/src/db/schema.ts)

**Проблема:** Запросы вида `WHERE last_write_server_version > ?` без индекса приводят к full table scan.

**Решение:**

```typescript
export const messages = sqliteTable(
  "messages",
  {
    // ...
    lastWriteServerVersion: integer("last_write_server_version")
      .notNull()
      .default(0),
  },
  (table) => ({
    lastWriteIdx: index("messages_last_write_idx").on(
      table.lastWriteServerVersion
    ),
    channelWriteIdx: index("messages_channel_write_idx").on(
      table.channelId,
      table.lastWriteServerVersion
    ),
  })
);
```

---

### 14. **Sync indicator не показывает ошибки детально**

**Файл:** [apps/web/src/components/SyncIndicator.tsx:35-54](file:///Users/kirill/Apps/tests/sync5/apps/web/src/components/SyncIndicator.tsx#L35-L54)

**Проблема:**

```typescript
case "error":
  return error || "Sync error";
```

**Edge case:** Пользователь видит только "Sync error" без контекста:

- Network error?
- Auth error?
- Server error?

**Решение:**

```typescript
// Добавить типизированные ошибки
interface SyncError {
  type: 'network' | 'auth' | 'server' | 'conflict';
  message: string;
  retryable: boolean;
}

// В UI показывать с action buttons
{error.type === 'network' && (
  <button onClick={retry}>Retry</button>
)}
```

---

### 15. **Отсутствие валидации channelId в sync endpoint**

**Файл:** [apps/server/src/routes/sync.ts:79-87](file:///Users/kirill/Apps/tests/sync5/apps/server/src/routes/sync.ts#L79-L87)

**Проблема:**

```typescript
if (channelId) {
  if (!allChannelIds.includes(channelId)) {
    return c.json({ toVersion: currentVersion, changes: [] });
  }
  // ...
}
```

**Edge case:** Если передан несуществующий channelId, сервер возвращает пустой ответ без ошибки.

**Решение:**

```typescript
if (channelId) {
  // Проверить существование канала
  const channelExists = await db
    .select()
    .from(channels)
    .where(eq(channels.id, channelId))
    .get();

  if (!channelExists) {
    return c.json({ error: "Channel not found" }, 404);
  }

  if (!allChannelIds.includes(channelId)) {
    return c.json({ error: "Not a member of this channel" }, 403);
  }
}
```

---

### 16. **Очистка старых deleted записей**

**Проблема:** Soft delete записи накапливаются в БД бесконечно.

**Edge case:**

1. За год удалено 100K сообщений
2. База данных раздувается
3. Sync queries становятся медленными (фильтрация deleted записей)

**Решение:** Добавить cleanup job:

```typescript
// Удалять hard delete записи старше 30 дней
async function cleanupOldDeletes() {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  await db
    .delete(messages)
    .where(
      and(isNotNull(messages.deletedAt), lt(messages.deletedAt, thirtyDaysAgo))
    );
}

// Запускать раз в день
setInterval(cleanupOldDeletes, 24 * 60 * 60 * 1000);
```

---

### 17. **Нет проверки размера sync response**

**Проблема:** При большом количестве изменений response может быть очень большим (MBs).

**Решение:**

```typescript
// Добавить лимит на размер response
const MAX_RESPONSE_SIZE = 5 * 1024 * 1024; // 5MB

let totalSize = 0;
const paginatedChanges = [];

for (const change of changes) {
  const changeSize = JSON.stringify(change).length;
  if (totalSize + changeSize > MAX_RESPONSE_SIZE) {
    hasMore = true;
    break;
  }
  paginatedChanges.push(change);
  totalSize += changeSize;
}
```

---

### 18. **WebSocket не обрабатывает channel leave events**

**Проблема:** Когда пользователь покидает канал, WebSocket не отписывается автоматически.

**Решение:**

```typescript
// В broadcast для channel events
if (message.type === "channel_member_removed") {
  const removedUserId = message.data.userId;
  const ws = userConnections.get(removedUserId);
  if (ws) {
    unsubscribeFromChannel(ws, message.channelId);
    ws.send(
      JSON.stringify({
        type: "force_unsubscribed",
        channelId: message.channelId,
      })
    );
  }
}
```

---

## 📋 Рекомендации по улучшению

### Архитектурные улучшения

1. **Внедрить Event Sourcing**
   - Хранить все изменения как события (event log)
   - Упростить sync (просто читать события после версии N)
   - Легко откатывать изменения

2. **Использовать Operational Transforms (OT) или CRDT**
   - Автоматическое разрешение конфликтов
   - Поддержка collaborative editing

3. **Добавить vector clocks**
   - Более точное отслеживание каузальности
   - Лучшее разрешение конфликтов

### Производительность

1. **Batching**
   - Группировать мелкие изменения
   - Sync раз в N секунд вместо после каждого изменения

2. **Compression**
   - Сжимать sync response (gzip)
   - Уменьшить размер передаваемых данных

3. **Incremental sync**
   - Передавать только измененные поля (delta sync)
   - Уменьшить трафик

### Надежность

1. **Conflict resolution UI**
   - Показывать пользователю конфликты
   - Позволить выбрать версию

2. **Sync health monitoring**
   - Метрики: sync latency, failed syncs, conflict rate
   - Алерты при проблемах

3. **Idempotency keys**
   - Для каждой операции генерировать уникальный ключ
   - Защита от дублирования

---

## ✅ Что сделано хорошо

1. ✅ Использование Drizzle ORM с типобезопасностью
2. ✅ Soft delete для синхронизации удалений
3. ✅ WebSocket для real-time обновлений
4. ✅ Offline-first подход с local-first архитектурой
5. ✅ Optimistic UI с pending flags
6. ✅ Pagination в sync endpoint
7. ✅ Транзакции для атомарных операций
8. ✅ Heartbeat для WebSocket connections
9. ✅ Auto-reconnect с sync после восстановления соединения
10. ✅ Comprehensive logging для debugging

---

## 🎯 Приоритеты исправления

### Высокий приоритет (Critical)

1. TODO Исправить race condition в `incrementServerVersion` (#1)
2. TODO Использовать разные версии для связанных записей (#2)
3. TODO Каскадное удаление с версионированием (#3)
4. TODO Добавить права доступа в sync endpoint (#4)

### Средний приоритет

5. TODO Оптимизировать pagination (#5)
6. TODO Exclude создателя в WebSocket broadcast (#6)
7. TODO Conflict resolution на клиенте (#7)
8. TODO Дедупликация WebSocket событий (#8)
9. TODO Transactional getCurrentServerVersion (#9)

### Низкий приоритет

10. TODO Добавить индексы на lastWriteServerVersion (#13)
11. TODO Улучшить error handling в UI (#14)
12. TODO Валидация channelId (#15)
13. TODO Cleanup старых deleted записей (#16)

---

## 📚 Дополнительные ресурсы

- [Local-first software principles](https://www.inkandswitch.com/local-first/)
- [CRDTs for mortals](https://github.com/pfrazee/crdt_notes)
- [Designing Data-Intensive Applications - Martin Kleppmann](https://dataintensive.net/)
- [Replication in Distributed Systems](https://martin.kleppmann.com/papers/replication.pdf)
