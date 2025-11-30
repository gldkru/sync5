# Аутентификация

## Обзор

Система использует **Better-Auth** с хранением сессий в SQLite через Drizzle.

- Тип логина: email + пароль
- Сессии хранятся в таблице `sessions`
- Аутентификация для REST: HTTP-only cookie с session token
- Аутентификация для WebSocket: отдельный session token, передаваемый в сообщениях

## Конфигурация Better-Auth

Файл: `apps/server/src/lib/auth.ts`

- Базовый путь API: `/api/auth`
- Источник данных: SQLite (через drizzleAdapter)
- Email/Password включен
- Параметры сессии:
  - `expiresIn: 7 дней` — срок жизни сессии
  - `updateAge: 1 день` — интервал обновления сессии при активности

## REST эндпоинты аутентификации

Реализуются Better-Auth, фактические пути соответствуют `docs/api.md`:

- `POST /api/auth/sign-up/email` — регистрация пользователя
- `POST /api/auth/sign-in/email` — вход
- `POST /api/auth/sign-out` — выход
- `GET /api/auth/session` — получение текущей сессии

Сервер ожидает HTTP-only cookie с session token.

## Middleware авторизации

Файл: `apps/server/src/index.ts`

- Все защищённые роуты (`/api/channels/*`, `/api/sync/*`) используют middleware:
  - `auth.api.getSession({ headers: c.req.raw.headers })`
  - При отсутствии сессии возвращается `401 Unauthorized`
  - При успехе в контекст Hono записываются `user` и `session`

## Клиентский auth

Файл: `apps/web/src/lib/auth.ts`

- Используется `createAuthClient` из `better-auth/react`:
  - `baseURL: "http://localhost:4000"`
- Экспортируются:
  - `signIn`, `signUp`, `signOut`
  - `useSession` — React-хук для получения сессии на клиенте

### Offline-сессия

Файл: `apps/web/src/hooks/useOfflineSession.ts`

- Обёртка над `useSession` с локальным кешем в `localStorage` (`sync5-session-cache`)
- Содержит:
  - данные пользователя и сессии
  - `expiresAt` (в миллисекундах)
  - `cachedAt` — время кеширования
- Поведение:
  - При маунте читает кеш
  - При наличии валидной серверной сессии обновляет кеш
  - При уходе в offline использует закешированную сессию
  - При выходе из аккаунта очищает кеш

Подробнее про offline-поведение — см. `offline-first.md`.
