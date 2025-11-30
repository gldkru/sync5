# REST API Documentation

## Base URL

```
http://localhost:4000/api
```

## Swagger UI

Интерактивная документация доступна по адресу:

```
http://localhost:4000/api/docs
```

---

## Authentication

### Sign Up

**Endpoint:** `POST /api/auth/sign-up/email`

**Request:**

```json
{
  "email": "user@example.com",
  "password": "securePassword123",
  "name": "John Doe"
}
```

**Response:** `200 OK`

```json
{
  "user": {
    "id": "user_123",
    "email": "user@example.com",
    "name": "John Doe"
  },
  "session": {
    "token": "session_token_xyz"
  }
}
```

**Errors:**

- `400` - Invalid email/password
- `409` - Email already exists

---

### Sign In

**Endpoint:** `POST /api/auth/sign-in/email`

**Request:**

```json
{
  "email": "user@example.com",
  "password": "securePassword123"
}
```

**Response:** `200 OK`

```json
{
  "user": {
    "id": "user_123",
    "email": "user@example.com",
    "name": "John Doe"
  },
  "session": {
    "token": "session_token_xyz"
  }
}
```

**Errors:**

- `400` - Invalid credentials
- `404` - User not found

---

### Sign Out

**Endpoint:** `POST /api/auth/sign-out`

**Headers:**

```
Cookie: better-auth.session_token=session_token_xyz
```

**Response:** `200 OK`

---

### Get Session

**Endpoint:** `GET /api/auth/session`

**Headers:**

```
Cookie: better-auth.session_token=session_token_xyz
```

**Response:** `200 OK`

```json
{
  "user": {
    "id": "user_123",
    "email": "user@example.com",
    "name": "John Doe"
  },
  "session": {
    "token": "session_token_xyz",
    "expiresAt": "2024-12-31T23:59:59Z"
  }
}
```

**Errors:**

- `401` - Not authenticated

---

## Channels

### List User Channels

**Endpoint:** `GET /api/channels`

**Headers:**

```
Cookie: better-auth.session_token=session_token_xyz
```

**Response:** `200 OK`

```json
{
  "channels": [
    {
      "id": "ch_1",
      "name": "General",
      "description": "General discussion",
      "createdBy": "user_123",
      "createdAt": "2024-01-01T10:00:00Z",
      "updatedAt": "2024-01-01T10:00:00Z",
      "lastWriteServerVersion": 100,
      "deletedAt": null
    }
  ]
}
```

---

### Discover Channels

**Endpoint:** `GET /api/channels/discover`

**Headers:**

```
Cookie: better-auth.session_token=session_token_xyz
```

**Response:** `200 OK`

```json
{
  "channels": [
    {
      "id": "ch_1",
      "name": "General",
      "description": "General discussion",
      "createdBy": "user_123",
      "createdAt": "2024-01-01T10:00:00Z",
      "updatedAt": "2024-01-01T10:00:00Z",
      "lastWriteServerVersion": 100,
      "deletedAt": null,
      "memberCount": 5,
      "isMember": true
    },
    {
      "id": "ch_2",
      "name": "Random",
      "memberCount": 3,
      "isMember": false
    }
  ]
}
```

---

### Create Channel

**Endpoint:** `POST /api/channels`

**Headers:**

```
Cookie: better-auth.session_token=session_token_xyz
Content-Type: application/json
```

**Request:**

```json
{
  "name": "New Channel",
  "description": "Optional description"
}
```

**Response:** `201 Created`

```json
{
  "id": "ch_new",
  "name": "New Channel",
  "description": "Optional description",
  "createdBy": "user_123",
  "createdAt": "2024-01-01T12:00:00Z",
  "updatedAt": "2024-01-01T12:00:00Z",
  "lastWriteServerVersion": 150,
  "deletedAt": null
}
```

**Validation:**

- `name`: 1-100 characters, required
- `description`: max 500 characters, optional

**Errors:**

- `400` - Validation error
- `401` - Not authenticated

---

### Get Channel

**Endpoint:** `GET /api/channels/:id`

**Response:** `200 OK`

```json
{
  "id": "ch_1",
  "name": "General",
  "description": "General discussion",
  "createdBy": "user_123",
  "createdAt": "2024-01-01T10:00:00Z",
  "updatedAt": "2024-01-01T10:00:00Z",
  "lastWriteServerVersion": 100,
  "deletedAt": null
}
```

**Errors:**

- `404` - Channel not found

---

### Update Channel

**Endpoint:** `PATCH /api/channels/:id`

**Request:**

```json
{
  "name": "Updated Name",
  "description": "Updated description"
}
```

**Response:** `200 OK`

```json
{
  "id": "ch_1",
  "name": "Updated Name",
  "description": "Updated description",
  "lastWriteServerVersion": 151
}
```

**Errors:**

- `403` - Not authorized (only admins)
- `404` - Channel not found

---

### Delete Channel (Soft Delete)

**Endpoint:** `DELETE /api/channels/:id`

**Response:** `200 OK`

```json
{
  "success": true
}
```

**Errors:**

- `403` - Not authorized
- `404` - Channel not found

---

### Join Channel

**Endpoint:** `POST /api/channels/:id/join`

**Response:** `200 OK`

```json
{
  "success": true
}
```

**Errors:**

- `404` - Channel not found

---

### Get Channel Members

**Endpoint:** `GET /api/channels/:id/members`

**Response:** `200 OK`

```json
{
  "members": [
    {
      "id": "user_123",
      "name": "John Doe",
      "email": "john@example.com",
      "role": "admin",
      "joinedAt": "2024-01-01T10:00:00Z"
    },
    {
      "id": "user_456",
      "name": "Jane Smith",
      "email": "jane@example.com",
      "role": "member",
      "joinedAt": "2024-01-02T10:00:00Z"
    }
  ]
}
```

---

## Messages

### List Messages

**Endpoint:** `GET /api/channels/:channelId/messages`

**Query Parameters:**

- `limit` (optional, default: 50) - Number of messages
- `offset` (optional, default: 0) - Offset for pagination

**Example:**

```
GET /api/channels/ch_1/messages?limit=20&offset=0
```

**Response:** `200 OK`

```json
{
  "messages": [
    {
      "id": "msg_1",
      "channelId": "ch_1",
      "userId": "user_123",
      "content": "Hello, world!",
      "createdAt": "2024-01-01T10:05:00Z",
      "updatedAt": "2024-01-01T10:05:00Z",
      "lastWriteServerVersion": 101,
      "deletedAt": null,
      "user": {
        "id": "user_123",
        "name": "John Doe"
      }
    }
  ]
}
```

**Errors:**

- `403` - Not a member of this channel
- `404` - Channel not found

---

### Create Message

**Endpoint:** `POST /api/channels/:channelId/messages`

**Request:**

```json
{
  "content": "Hello, everyone!"
}
```

**Response:** `201 Created`

```json
{
  "id": "msg_new",
  "channelId": "ch_1",
  "userId": "user_123",
  "content": "Hello, everyone!",
  "createdAt": "2024-01-01T12:00:00Z",
  "updatedAt": "2024-01-01T12:00:00Z",
  "lastWriteServerVersion": 152,
  "deletedAt": null,
  "user": {
    "id": "user_123",
    "name": "John Doe"
  }
}
```

**Validation:**

- `content`: 1-4000 characters, required

**Errors:**

- `400` - Validation error
- `403` - Not a member
- `404` - Channel not found

**Side Effects:**

- WebSocket broadcast to all channel members

---

### Update Message

**Endpoint:** `PATCH /api/channels/:channelId/messages/:messageId`

**Request:**

```json
{
  "content": "Updated message content"
}
```

**Response:** `200 OK`

```json
{
  "id": "msg_1",
  "channelId": "ch_1",
  "userId": "user_123",
  "content": "Updated message content",
  "updatedAt": "2024-01-01T12:05:00Z",
  "lastWriteServerVersion": 153
}
```

**Errors:**

- `403` - Not the message author
- `404` - Message not found

**Side Effects:**

- WebSocket broadcast `message_updated`

---

### Delete Message (Soft Delete)

**Endpoint:** `DELETE /api/channels/:channelId/messages/:messageId`

**Response:** `200 OK`

```json
{
  "success": true
}
```

**Errors:**

- `403` - Not authorized (author or admin)
- `404` - Message not found

**Side Effects:**

- WebSocket broadcast `message_deleted`

---

## Sync

### Get Changes Since Version

**Endpoint:** `GET /api/sync`

**Query Parameters:**

- `since` (optional, default: `0`) - Last synced version
- `channelId` (optional) - Filter by channel

**Example:**

```
GET /api/sync?since=100&channelId=ch_1
```

**Response:** `200 OK`

```json
{
  "toVersion": 150,
  "changes": [
    {
      "entity": "message",
      "recordId": "msg_1",
      "data": {
        "id": "msg_1",
        "channelId": "ch_1",
        "content": "Hello!",
        "lastWriteServerVersion": 145,
        "createdAt": "2024-01-01T10:00:00Z",
        "user": {
          "id": "user_123",
          "name": "John Doe"
        }
      },
      "deleted": false
    },
    {
      "entity": "channel",
      "recordId": "ch_2",
      "data": {
        "id": "ch_2",
        "name": "Deleted Channel",
        "lastWriteServerVersion": 148
      },
      "deleted": true
    }
  ],
  "hasMore": false
}
```

**Response Fields:**

- `toVersion` - Version to use for next sync request
- `changes` - Array of changes
- `hasMore` - True if there are more changes (pagination)

**Change Types:**

- `entity`: "channel" | "channel_member" | "message" | "user"
- `deleted`: true if record was deleted

**Pagination:**

- If `hasMore: true`, make another request with `since=toVersion`
- Repeat until `hasMore: false`

**Access Control:**

- Only returns changes for channels user has access to
- Includes deleted memberships (so user knows they were removed)

---

### Get Current Server Version

**Endpoint:** `GET /api/sync/version`

**Response:** `200 OK`

```json
{
  "version": 150
}
```

**Use Case:**

- Check if local data is up-to-date
- Useful for debugging

---

## Error Responses

### Standard Error Format

```json
{
  "error": "Error message",
  "details": {
    "field": "validation error"
  }
}
```

### HTTP Status Codes

- `200` - Success
- `201` - Created
- `400` - Bad Request (validation error)
- `401` - Unauthorized (not authenticated)
- `403` - Forbidden (not authorized)
- `404` - Not Found
- `409` - Conflict (e.g., email already exists)
- `500` - Internal Server Error

---

## Rate Limiting

**Current:** Not implemented

**Planned:**

- 100 requests per minute per user
- 1000 requests per hour per user
- Separate limits for sync endpoint (higher)

**Headers:**

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1704110400
```

---

## Versioning

**Current Version:** v1 (без версионирования в URL)

Текущая реализация не использует версионирование в URL:

```
/api/channels
/api/sync
```

**Планируемое версионирование (Future):**

```
/api/v1/channels
/api/v2/channels
```

**Breaking Changes (при внедрении):**

- Новая мажорная версия API
- Поддержка старых версий в течение 6 месяцев
- Deprecation warnings в response headers

---

## CORS

**Allowed Origins:**

- Development: `http://localhost:4001`, `http://localhost:4173`
- Production: `https://app.example.com`

**Allowed Methods:**

```
GET, POST, PATCH, DELETE, OPTIONS
```

**Allowed Headers:**

```
Content-Type, Authorization, Cookie
```

**Credentials:**

```
Access-Control-Allow-Credentials: true
```

---

## Security

### Authentication

- HTTP-only cookies for session tokens
- Session expiration: 7 days
- Secure flag in production (HTTPS only)

### Authorization

- Role-based access control (admin/member)
- Channel membership verification
- Message ownership verification

### Input Validation

- Zod schemas for all inputs
- SQL injection prevention via ORM
- XSS prevention (React escapes by default)

---

## Performance

### Caching

- TanStack Query client-side caching
- No server-side caching currently

### Pagination

- All list endpoints support limit/offset
- Sync endpoint has automatic pagination (limit: 1000)

### Indexes

- All foreign keys indexed
- `lastWriteServerVersion` indexed for sync queries
- Composite indexes for common queries

---

## Testing API

### Using curl

**Sign Up:**

```bash
curl -X POST http://localhost:4000/api/auth/sign-up/email \
  -H "Content-Type: application/json" \
  -d '{
    "email": "test@example.com",
    "password": "password123",
    "name": "Test User"
  }'
```

**Create Channel:**

```bash
curl -X POST http://localhost:4000/api/channels \
  -H "Content-Type: application/json" \
  -H "Cookie: better-auth.session_token=YOUR_TOKEN" \
  -d '{
    "name": "Test Channel",
    "description": "Testing"
  }'
```

### Using Swagger UI

1. Открыть http://localhost:4000/api/docs
2. Нажать "Authorize"
3. Ввести session token
4. Тестировать endpoints интерактивно

---

## Webhooks (Planned)

**Feature:** Получение уведомлений о событиях через HTTP callbacks

**Example:**

```json
{
  "event": "message.created",
  "timestamp": "2024-01-01T10:00:00Z",
  "data": {
    "messageId": "msg_1",
    "channelId": "ch_1",
    "userId": "user_123",
    "content": "Hello!"
  }
}
```

**Events:**

- `message.created`
- `message.updated`
- `message.deleted`
- `channel.created`
- `channel.updated`
- `member.joined`
- `member.left`

---

## GraphQL (Future Consideration)

**Pros:**

- Flexible queries
- Reduced over-fetching
- Type-safe schema

**Cons:**

- Added complexity
- Caching challenges
- Need for additional tooling

**Decision:** REST достаточно для текущих требований. GraphQL можно рассмотреть при необходимости более сложных запросов.

---

## Changelog

### v1.0.0 (2024-11-30)

- Initial API release
- Authentication endpoints
- Channels CRUD
- Messages CRUD
- Sync endpoint
- WebSocket protocol

---

## Support

- Documentation: [/docs](../README.md)
- Issues: GitHub Issues
- Email: support@example.com
