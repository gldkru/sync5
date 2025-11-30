# Развертывание

## Development окружение

Для локальной разработки используется монорепозиторий с Turborepo.

### Требования

- Node.js 18+
- pnpm 9+

### Шаги запуска

```bash
# Установка зависимостей
pnpm install

# Инициализация базы данных (SQLite)
cd apps/server
pnpm db:push
cd ../..

# Запуск dev-серверов (API + client)
pnpm dev
```

Адреса по умолчанию:

- API сервер: `http://localhost:4000`
- Web клиент: `http://localhost:4001`
- Swagger UI: `http://localhost:4000/api/docs`
- WebSocket: `ws://localhost:4000`

## Production (рекомендации)

В текущем репозитории нет готовых CI/CD workflow и production-конфигурации, но стек ориентирован на:

- Backend:
  - Node.js + Hono на любом Node-хостинге (Fly.io, Railway и т.п.)
  - SQLite (MVP) или PostgreSQL (после миграции)
- Frontend:
  - Любой static hosting: Vercel, Netlify, Cloudflare Pages

### Общие шаги деплоя

1. **Сборка клиента**
   ```bash
   cd apps/web
   pnpm build
   ```
2. **Сборка сервера**
   ```bash
   cd apps/server
   pnpm build
   ```
3. **Миграции БД** (на production окружении)
   ```bash
   pnpm db:push
   ```
4. **Настройка переменных окружения** (`.env`):
   - `DATABASE_URL` — путь к БД
   - `BETTER_AUTH_SECRET` — секрет для Better-Auth
   - `BETTER_AUTH_URL` — публичный URL API (`https://api.example.com`)
   - `PORT` — порт сервера

Подробнее про dev-setup — в `development.md`.
