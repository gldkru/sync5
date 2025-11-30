# Sync5 Chat - Техническая документация

> Многопользовательский чат с инкрементальной синхронизацией данных (Sync Engine)

## 📚 Оглавление

### Обзор проекта
- [Архитектура системы](./architecture.md) - общая архитектура, компоненты, data flow
- [Технологический стек](./tech-stack.md) - используемые технологии и обоснование выбора

### Sync Engine
- [Sync Engine - Подробное описание](./sync-engine.md) - механизм синхронизации данных
- [Схема базы данных](./database.md) - структура таблиц, индексы, миграции
- [Конфликты и их разрешение](./conflict-resolution.md) - стратегии разрешения конфликтов

### API и протоколы
- [REST API](./api.md) - документация всех endpoints
- [WebSocket протокол](./websocket.md) - real-time коммуникация
- [Аутентификация](./authentication.md) - better-auth, сессии, безопасность

### Клиент
- [Клиентская архитектура](./client.md) - React, TanStack Query, Zustand
- [Локальная база данных](./local-database.md) - Dexie, IndexedDB, схема
- [Offline-first подход](./offline-first.md) - PWA, Service Workers

### Разработка и развертывание
- [Руководство по разработке](./development.md) - setup, запуск, тестирование
- [Развертывание](./deployment.md) - production build, hosting
- [Мониторинг и отладка](./monitoring.md) - логирование, метрики, debugging

### Качество кода
- [Code Review](./review.md) - найденные проблемы, edge cases, рекомендации
- [Тестирование](./testing.md) - unit tests, integration tests, E2E

---

## 🚀 Быстрый старт

```bash
# Установка зависимостей
pnpm install

# Инициализация базы данных
pnpm --filter @sync5/server db:push

# Запуск в режиме разработки
pnpm dev
```

**URLs:**
- Client: http://localhost:4001
- Server API: http://localhost:4000
- Swagger UI: http://localhost:4000/api/docs

---

## 🏗️ Архитектура в кратце

```
┌─────────────┐         REST API          ┌─────────────┐
│   Web Client│◄──────────────────────────►│   Server    │
│   (React)   │         WebSocket          │   (Hono)    │
│             │                            │             │
│  ┌────────┐ │                            │  ┌────────┐ │
│  │ Dexie  │ │                            │  │ SQLite │ │
│  │(IndexDB)│ │                            │  │   DB   │ │
│  └────────┘ │                            │  └────────┘ │
└─────────────┘                            └─────────────┘
```

**Ключевые особенности:**
- 📱 Offline-first - работает без интернета
- ⚡ Optimistic UI - мгновенный отклик
- 🔄 Incremental sync - синхронизация только изменений
- 🔐 Type-safe - полная типобезопасность
- 🎯 Real-time - WebSocket для live обновлений

---

## 📖 Основные концепции

### Server Version Counter
Глобальный счетчик, который инкрементируется при каждой записи:

```typescript
const serverVer = incrementServerVersion(); // 100 -> 101
await db.insert(messages).values({
  content: "Hello",
  lastWriteServerVersion: serverVer, // 101
});
```

### Sync Endpoint
Клиент запрашивает изменения с последней известной версии:

```http
GET /api/sync?since=100
```

### Conflict Resolution
Last-Write-Wins (LWW) - побеждает запись с большей версией:

```typescript
if (serverVersion > localVersion) {
  applyServerChange();
}
```

---

## 🎯 Рекомендуемый порядок чтения

1. **Новичкам:**
   1. [Архитектура системы](./architecture.md)
   2. [Sync Engine](./sync-engine.md)
   3. [Руководство по разработке](./development.md)

2. **Разработчикам бэкенда:**
   1. [REST API](./api.md)
   2. [Схема БД](./database.md)
   3. [WebSocket протокол](./websocket.md)

3. **Разработчикам фронтенда:**
   1. [Клиентская архитектура](./client.md)
   2. [Локальная БД](./local-database.md)
   3. [Offline-first](./offline-first.md)

4. **Tech Lead / Архитекторам:**
   1. [Code Review](./review.md)
   2. [Конфликты и их разрешение](./conflict-resolution.md)
   3. [Мониторинг и отладка](./monitoring.md)

---

## 🔗 Полезные ссылки

- [Проект на GitHub](#)
- [Issue Tracker](#)
- [Changelog](../CHANGELOG.md)
- [Contributing Guide](../CONTRIBUTING.md)

---

## 📝 Лицензия

MIT License - см. [LICENSE](../LICENSE)

---

**Версия документации:** 1.0.0  
**Последнее обновление:** 2025-11-30
