# Клиентская архитектура

## Обзор

Клиент — это React-приложение (`apps/web`), использующее:

- React 19
- React Router
- TanStack Query — для серверного состояния
- Zustand — для глобального стора синхронизации
- Dexie — локальная IndexedDB база
- WebSocket — для real-time событий

## Структура

Файл: `apps/web/src`

- `components/` — UI-компоненты (чат, список каналов, индикаторы)
- `hooks/` — хук `useWebSocket`, `useOfflineSession` и др.
- `lib/` — клиенты API, auth, Dexie-обёртки
- `stores/` — Zustand-сторы (в т.ч. `useSyncStore`)
- `pages/` — страничные компоненты

## Состояние

### Server state (TanStack Query)

Используется для запросов к REST API (`/api/channels`, `/api/sync` и т.п.):

- Кеширование ответов
- Автоматический refetch
- Optimistic updates поверх локальной БД

### Client state (Zustand)

`useSyncStore` хранит:

- статус синхронизации (`idle`, `syncing`, `error`, `offline`)
- `lastSyncedVersion`
- количество локальных pending-изменений
- флаг `isOnline`

Также содержит методы `sync`, `syncPendingMessages` и т.п.

## WebSocket-клиент

Файл: `apps/web/src/hooks/useWebSocket.ts`

- Подключается к `ws://localhost:4000`
- После открытия соединения отправляет `auth` с сессионным token
- Обрабатывает события:
  - `auth_success` / `auth_error`
  - `subscribed` / `unsubscribed`
  - `new_message` / `message_updated` / `message_deleted`
  - `sync_required`
- При получении событий сообщений вызывает `applySyncChanges` для локальной БД
- При разрыве соединения:
  - пытается переподключиться через 3 секунды
  - вызывает `sync()` для подтягивания пропущенных изменений

## Offline-first на клиенте

Основная логика offline-поддержки:

- Все сущности (каналы, сообщения, участники) дублируются в Dexie
- При отправке сообщения сначала пишется запись в локальную БД с `pendingSync=1`
- Синхронизация с сервером и обновление локальных записей выполняется через `sync` и `/api/sync`
- При отсутствии сети UI продолжает работать на локальных данных

Детали схемы локальной БД — в `local-database.md`.
