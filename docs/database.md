# Схема базы данных

## Overview

SQLite база данных с поддержкой инкрементальной синхронизации через `server_version` counter.

**Location:** `apps/server/data/app.db`

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o{ accounts : has
    users ||--o{ channels : creates
    users ||--o{ channel_members : belongs_to
    users ||--o{ messages : writes
    channels ||--o{ channel_members : has
    channels ||--o{ messages : contains

    users {
        text id PK
        text email UK
        text name
        integer email_verified
        text image
        timestamp created_at
        timestamp updated_at
        integer last_write_server_version
        timestamp deleted_at
    }

    sessions {
        text id PK
        text user_id FK
        timestamp expires_at
        text token UK
        text ip_address
        text user_agent
        timestamp created_at
        timestamp updated_at
    }

    channels {
        text id PK
        text name
        text description
        text created_by FK
        timestamp created_at
        timestamp updated_at
        integer last_write_server_version
        timestamp deleted_at
    }

    channel_members {
        text id PK
        text channel_id FK
        text user_id FK
        text role
        timestamp joined_at
        integer last_write_server_version
        timestamp deleted_at
    }

    messages {
        text id PK
        text channel_id FK
        text user_id FK
        text content
        timestamp created_at
        timestamp updated_at
        integer last_write_server_version
        timestamp deleted_at
    }

    server_version {
        integer id PK
        integer version
    }

    accounts {
        text id PK
        text user_id FK
        text account_id
        text provider_id
        text access_token
        text refresh_token
        text scope
        text password
        timestamp created_at
        timestamp updated_at
    }

    verifications {
        text id PK
        text identifier
        text value
        timestamp expires_at
        timestamp created_at
        timestamp updated_at
    }
```

---

## Tables

### server_version

Глобальный счетчик версий для всех изменений.

**Schema:**

```sql
CREATE TABLE server_version (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version INTEGER NOT NULL DEFAULT 0
);
```

**Columns:**

- `id`: Primary key (всегда 1)
- `version`: Текущая версия (монотонно возрастающая)

**Indexes:** None

**Sample Data:**

```sql
INSERT INTO server_version (id, version) VALUES (1, 0);
```

---

### users

Пользователи системы (управляется Better-Auth).

**Schema:**

```typescript
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastWriteServerVersion: integer("last_write_server_version")
    .notNull()
    .default(0),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});
```

**Columns:**

- `id`: UUID, primary key
- `email`: Unique email address
- `name`: Display name
- `email_verified`: Boolean (0/1)
- `image`: Optional profile image URL
- `created_at`: Timestamp (UNIX epoch in milliseconds)
- `updated_at`: Timestamp
- `last_write_server_version`: Version when last modified
- `deleted_at`: Soft delete timestamp

**Indexes:**

- PRIMARY KEY on `id`
- UNIQUE on `email`

**Recommended Indexes:**

```sql
CREATE INDEX idx_users_last_write ON users(last_write_server_version);
CREATE INDEX idx_users_deleted ON users(deleted_at) WHERE deleted_at IS NOT NULL;
```

---

### sessions

Пользовательские сессии (управляется Better-Auth).

**Schema:**

```typescript
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});
```

**Columns:**

- `id`: Session ID, primary key
- `user_id`: Foreign key to users
- `expires_at`: Session expiration timestamp
- `token`: Unique session token (HTTP-only cookie)
- `ip_address`: Client IP
- `user_agent`: Client browser/device
- `created_at`: When session created
- `updated_at`: When session last used

**Indexes:**

- PRIMARY KEY on `id`
- UNIQUE on `token`
- FOREIGN KEY on `user_id` → `users.id` (CASCADE DELETE)

**Recommended Indexes:**

```sql
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
```

---

### accounts

Аккаунты OAuth (управляется Better-Auth).

**Schema:**

```typescript
export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", {
    mode: "timestamp",
  }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", {
    mode: "timestamp",
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});
```

**Columns:**

- `id`: Account ID, primary key
- `user_id`: Foreign key to users
- `account_id`: External account identifier
- `provider_id`: OAuth provider (e.g., "google", "github")
- `access_token`: OAuth access token
- `refresh_token`: OAuth refresh token
- `scope`: OAuth scopes
- `password`: For email/password auth (hashed)

**Indexes:**

- PRIMARY KEY on `id`
- FOREIGN KEY on `user_id` → `users.id` (CASCADE DELETE)

---

### verifications

Токены верификации (управляется Better-Auth).

**Schema:**

```typescript
export const verifications = sqliteTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});
```

**Columns:**

- `id`: Verification ID, primary key
- `identifier`: Email or other identifier
- `value`: Verification token/code
- `expires_at`: Expiration timestamp

**Use Cases:**

- Email verification
- Password reset tokens

---

### channels

Каналы для групповых чатов.

**Schema:**

```typescript
export const channels = sqliteTable("channels", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastWriteServerVersion: integer("last_write_server_version")
    .notNull()
    .default(0),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});
```

**Columns:**

- `id`: UUID, primary key
- `name`: Channel name (1-100 chars)
- `description`: Optional description (max 500 chars)
- `created_by`: User ID кто создал
- `created_at`: Creation timestamp
- `updated_at`: Last update timestamp
- `last_write_server_version`: Sync version
- `deleted_at`: Soft delete timestamp

**Indexes:**

- PRIMARY KEY on `id`
- FOREIGN KEY on `created_by` → `users.id`

**Recommended Indexes:**

```sql
CREATE INDEX idx_channels_last_write ON channels(last_write_server_version);
CREATE INDEX idx_channels_created_by ON channels(created_by);
CREATE INDEX idx_channels_deleted ON channels(deleted_at) WHERE deleted_at IS NOT NULL;
```

---

### channel_members

Участники каналов (many-to-many relationship).

**Schema:**

```typescript
export const channelMembers = sqliteTable("channel_members", {
  id: text("id").primaryKey(),
  channelId: text("channel_id")
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["admin", "member"] })
    .notNull()
    .default("member"),
  joinedAt: integer("joined_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastWriteServerVersion: integer("last_write_server_version")
    .notNull()
    .default(0),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});
```

**Columns:**

- `id`: UUID, primary key
- `channel_id`: Foreign key to channels
- `user_id`: Foreign key to users
- `role`: "admin" or "member"
- `joined_at`: When user joined
- `last_write_server_version`: Sync version
- `deleted_at`: Soft delete (user left channel)

**Indexes:**

- PRIMARY KEY on `id`
- FOREIGN KEY on `channel_id` → `channels.id` (CASCADE DELETE)
- FOREIGN KEY on `user_id` → `users.id` (CASCADE DELETE)

**Recommended Indexes:**

```sql
CREATE INDEX idx_members_channel ON channel_members(channel_id);
CREATE INDEX idx_members_user ON channel_members(user_id);
CREATE INDEX idx_members_last_write ON channel_members(last_write_server_version);
CREATE INDEX idx_members_channel_user ON channel_members(channel_id, user_id);
```

---

### messages

Сообщения в каналах.

**Schema:**

```typescript
export const messages = sqliteTable("messages", {
  id: text("id").primaryKey(),
  channelId: text("channel_id")
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  content: text("content").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastWriteServerVersion: integer("last_write_server_version")
    .notNull()
    .default(0),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});
```

**Columns:**

- `id`: UUID, primary key
- `channel_id`: Foreign key to channels
- `user_id`: Foreign key to users (author)
- `content`: Message text (1-4000 chars)
- `created_at`: Creation timestamp
- `updated_at`: Last edit timestamp
- `last_write_server_version`: Sync version
- `deleted_at`: Soft delete timestamp

**Indexes:**

- PRIMARY KEY on `id`
- FOREIGN KEY on `channel_id` → `channels.id` (CASCADE DELETE)
- FOREIGN KEY on `user_id` → `users.id`

**Recommended Indexes:**

```sql
CREATE INDEX idx_messages_channel ON messages(channel_id);
CREATE INDEX idx_messages_user ON messages(user_id);
CREATE INDEX idx_messages_last_write ON messages(last_write_server_version);
CREATE INDEX idx_messages_channel_write ON messages(channel_id, last_write_server_version);
CREATE INDEX idx_messages_created ON messages(created_at);
```

---

## Migrations

### Using Drizzle Kit

**Generate Migration:**

```bash
cd apps/server
pnpm db:generate
```

**Apply Migration:**

```bash
pnpm db:push
```

**Configuration:**

```typescript
// drizzle.config.ts
export default {
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  driver: "better-sqlite",
  dbCredentials: {
    url: "./data/app.db",
  },
};
```

---

## Data Integrity

### Foreign Keys

**Enabled by default:**

```typescript
const sqlite = new Database("./data/app.db");
sqlite.pragma("foreign_keys = ON");
```

### Cascade Delete

- `sessions` → удаляются при удалении `users`
- `channel_members` → удаляются при удалении `channels` или `users`
- `messages` → удаляются при удалении `channels`

### Soft Delete

Вместо физического удаления используется `deleted_at`:

```sql
-- Вместо DELETE
UPDATE messages SET deleted_at = CURRENT_TIMESTAMP WHERE id = 'msg_1';

-- Фильтрация в запросах
SELECT * FROM messages WHERE deleted_at IS NULL;
```

---

## Query Patterns

### Get User's Channels

```sql
SELECT c.*
FROM channels c
INNER JOIN channel_members cm ON cm.channel_id = c.id
WHERE cm.user_id = 'user_123'
  AND cm.deleted_at IS NULL
  AND c.deleted_at IS NULL;
```

### Get Channel Messages

```sql
SELECT m.*, u.name, u.email
FROM messages m
INNER JOIN users u ON u.id = m.user_id
WHERE m.channel_id = 'ch_1'
  AND m.deleted_at IS NULL
ORDER BY m.created_at DESC
LIMIT 50;
```

### Sync Query

```sql
SELECT * FROM messages
WHERE last_write_server_version > 100
ORDER BY last_write_server_version ASC
LIMIT 1000;
```

---

## Performance Optimization

### 1. Indexes

**Critical indexes для sync:**

```sql
CREATE INDEX idx_messages_last_write ON messages(last_write_server_version);
CREATE INDEX idx_channels_last_write ON channels(last_write_server_version);
CREATE INDEX idx_members_last_write ON channel_members(last_write_server_version);
```

**Composite indexes:**

```sql
-- Для фильтрации по каналу + версии
CREATE INDEX idx_messages_channel_write
  ON messages(channel_id, last_write_server_version);

-- Для проверки membership
CREATE INDEX idx_members_channel_user
  ON channel_members(channel_id, user_id);
```

### 2. ANALYZE

Периодически обновлять статистику:

```sql
ANALYZE;
```

### 3. VACUUM

Периодически дефрагментировать:

```sql
VACUUM;
```

### 4. WAL Mode

Write-Ahead Logging для лучшей производительности:

```typescript
sqlite.pragma("journal_mode = WAL");
```

---

## Backup Strategy

### 1. File-based Backup

```bash
# Простое копирование
cp data/app.db data/app.db.backup

# С timestamp
cp data/app.db "data/app.db.$(date +%Y%m%d_%H%M%S)"
```

### 2. SQLite Backup API

```typescript
import Database from "better-sqlite3";

function backupDatabase(source: string, destination: string) {
  const sourceDb = new Database(source);
  const destDb = new Database(destination);

  sourceDb.backup(destination);
}
```

### 3. Incremental Backup

Бэкап только изменений с последнего backup:

```sql
-- Track last backup version
CREATE TABLE backup_metadata (
  id INTEGER PRIMARY KEY,
  last_backup_version INTEGER
);

-- Backup changes since last version
SELECT * FROM messages
WHERE last_write_server_version > (
  SELECT last_backup_version FROM backup_metadata WHERE id = 1
);
```

---

## Monitoring

### Database Size

```sql
SELECT page_count * page_size as size
FROM pragma_page_count(), pragma_page_size();
```

### Table Sizes

```sql
SELECT
  name,
  (SELECT COUNT(*) FROM messages WHERE name = 'messages') as row_count
FROM sqlite_master
WHERE type = 'table';
```

### Index Usage

```sql
-- Check if index is used
EXPLAIN QUERY PLAN
SELECT * FROM messages WHERE last_write_server_version > 100;
```

---

## Security

### SQL Injection Prevention

Drizzle ORM автоматически экранирует параметры:

```typescript
// ✅ Safe - параметризованный запрос
db.select().from(messages).where(eq(messages.id, userInput));

// ❌ Unsafe - raw SQL без параметров
db.execute(sql`SELECT * FROM messages WHERE id = ${userInput}`);
```

### Encryption (Future)

SQLite поддерживает шифрование через SQLCipher:

```typescript
import Database from "better-sqlite3";

const db = new Database("encrypted.db");
db.pragma("key = 'your-secret-key'");
```

---

## Troubleshooting

### Database Locked

**Error:** `Error: database is locked`

**Причины:**

- Длинная транзакция
- Concurrent writes в non-WAL mode

**Решение:**

```typescript
// Включить WAL mode
sqlite.pragma("journal_mode = WAL");

// Увеличить timeout
sqlite.pragma("busy_timeout = 5000");
```

### Performance Degradation

**Симптомы:** Медленные запросы

**Debug:**

```sql
-- Check query plan
EXPLAIN QUERY PLAN SELECT ...;

-- Check indexes
SELECT * FROM sqlite_master WHERE type = 'index';

-- Analyze tables
ANALYZE;
```

---

## Links

- [SQLite Documentation](https://www.sqlite.org/docs.html)
- [Drizzle ORM](https://orm.drizzle.team/)
- [Better-Auth](https://better-auth.com/)
- [Architecture](./architecture.md)
- [Sync Engine](./sync-engine.md)
