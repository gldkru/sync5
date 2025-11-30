# WebSocket Protocol

## Overview

WebSocket соединение используется для real-time уведомлений о событиях (новые сообщения, обновления каналов и т.д.).

**URL:** `ws://localhost:4000` (development)

---

## Connection Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> Connecting: new WebSocket()
    Connecting --> Connected: onopen
    Connected --> Authenticated: auth message
    Authenticated --> Subscribed: subscribe message
    Authenticated --> Disconnected: onclose
    Subscribed --> Disconnected: onclose
    Disconnected --> Connecting: auto-reconnect (3s delay)
```

---

## Authentication

### 1. Client Connects

```typescript
const ws = new WebSocket("ws://localhost:4000");

ws.onopen = () => {
  console.log("WebSocket connected");
};
```

### 2. Send Auth Message

**Message:**

```json
{
  "type": "auth",
  "token": "session_token_xyz"
}
```

**TypeScript:**

```typescript
ws.send(
  JSON.stringify({
    type: "auth",
    token: sessionToken,
  })
);
```

### 3. Server Responds

**Success:**

```json
{
  "type": "auth_success",
  "user": {
    "id": "user_123",
    "name": "John Doe",
    "email": "john@example.com"
  }
}
```

**Failure:**

```json
{
  "type": "auth_error"
}
```

После `auth_error` сервер закрывает соединение.

Дополнительно, после успешной аутентификации сервер автоматически подписывает соединение на все каналы, в которых пользователь является участником. Клиент может отправлять дополнительные `subscribe`-сообщения для явной подписки на новые каналы.

---

## Channel Subscriptions

### Subscribe to Channel

**Message:**

```json
{
  "type": "subscribe",
  "channelId": "ch_1",
  "token": "session_token_xyz" // optional
}
```

**Response:**

```json
{
  "type": "subscribed",
  "channelId": "ch_1"
}
```

**Server Behavior:**

- Если соединение ещё не аутентифицировано и передан `token`, сервер попытается аутентифицировать WebSocket по этому токену.
- Проверят что пользователь является участником канала
- Добавляет соединение в список подписчиков канала
- При успехе отправляет `subscribed`

### Unsubscribe from Channel

**Message:**

```json
{
  "type": "unsubscribe",
  "channelId": "ch_1"
}
```

**Response:**

```json
{
  "type": "unsubscribed",
  "channelId": "ch_1"
}
```

---

## Event Messages

### New Message

Broadcast когда кто-то отправляет новое сообщение.

**Message:**

```json
{
  "type": "new_message",
  "channelId": "ch_1",
  "serverVersion": 145,
  "data": {
    "id": "msg_xyz",
    "channelId": "ch_1",
    "userId": "user_456",
    "content": "Hello, everyone!",
    "createdAt": "2024-01-01T10:00:00Z",
    "updatedAt": "2024-01-01T10:00:00Z",
    "lastWriteServerVersion": 145,
    "deletedAt": null,
    "user": {
      "id": "user_456",
      "name": "Jane Smith"
    }
  }
}
```

**Client Handling:**

```typescript
case 'new_message': {
  const change = {
    entity: 'message',
    recordId: message.data.id,
    data: message.data,
    deleted: false,
  };
  await applySyncChanges([change]);
  // UI automatically updates via TanStack Query
  break;
}
```

---

### Message Updated

Broadcast когда сообщение редактируется.

**Message:**

```json
{
  "type": "message_updated",
  "channelId": "ch_1",
  "serverVersion": 146,
  "data": {
    "id": "msg_xyz",
    "content": "Updated content",
    "updatedAt": "2024-01-01T10:05:00Z",
    "lastWriteServerVersion": 146
  }
}
```

**Client Handling:**

```typescript
case 'message_updated': {
  await applySyncChanges([{
    entity: 'message',
    recordId: message.data.id,
    data: message.data,
    deleted: false,
  }]);
  break;
}
```

---

### Message Deleted

Broadcast когда сообщение удаляется.

**Message:**

```json
{
  "type": "message_deleted",
  "channelId": "ch_1",
  "serverVersion": 147,
  "data": {
    "id": "msg_xyz"
  }
}
```

**Client Handling:**

```typescript
case 'message_deleted': {
  await applySyncChanges([{
    entity: 'message',
    recordId: message.data.id,
    data: message.data,
    deleted: true,
  }]);
  break;
}
```

---

### Sync Required

Сервер может попросить клиент выполнить полную синхронизацию.

**Message:**

```json
{
  "type": "sync_required",
  "channelId": "ch_1"
}
```

**Use Cases:**

- Сервер перезагрузился (потеряны подписки)
- Обнаружено расхождение данных
- Массовые изменения (bulk operations)

**Client Handling:**

```typescript
case 'sync_required': {
  await sync(message.channelId);
  break;
}
```

---

## Heartbeat

Сервер отправляет ping каждые 30 секунд для проверки соединения.

### Server Ping

Сервер вызывает:

```typescript
ws.ping();
```

### Client Pong

Браузерный WebSocket API автоматически отвечает на ping.

**Custom Implementation:**

```typescript
ws.on("ping", () => {
  ws.pong();
});
```

### Timeout Detection

Если клиент не отвечает на ping в течение 30 секунд:

```typescript
if (!ws.isAlive) {
  removeConnection(ws);
  ws.terminate();
}
```

---

## Auto-Reconnect

### Client-Side Logic

```typescript
ws.onclose = () => {
  console.log("WebSocket disconnected");
  setIsConnected(false);

  // Reconnect after 3 seconds
  setTimeout(() => {
    connect();
    // Trigger sync to catch missed changes
    sync().catch(console.error);
  }, 3000);
};
```

### Exponential Backoff (Recommended)

```typescript
let reconnectDelay = 1000; // Start with 1s
const MAX_DELAY = 30000; // Max 30s

ws.onclose = () => {
  setTimeout(() => {
    connect();
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_DELAY);
  }, reconnectDelay);
};

ws.onopen = () => {
  reconnectDelay = 1000; // Reset on successful connection
};
```

---

## Error Handling

### Connection Error

```typescript
ws.onerror = (error) => {
  console.error("WebSocket error:", error);
  // Browser will automatically trigger onclose
};
```

### Message Parsing Error

```typescript
ws.onmessage = (event) => {
  try {
    const message = JSON.parse(event.data);
    handleMessage(message);
  } catch (error) {
    console.error("Failed to parse message:", error);
    // Log for debugging, but don't crash
  }
};
```

---

## Server Implementation

### Connection Handler

```typescript
wss.on("connection", (ws: ExtendedWebSocket) => {
  ws.channels = new Set();
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", async (data) => {
    const message = JSON.parse(data.toString());

    switch (message.type) {
      case "auth": {
        const authResult = await authenticateWebSocket(message.token);
        if (authResult) {
          addConnection(ws, authResult.userId);
          ws.send(
            JSON.stringify({
              type: "auth_success",
              user: authResult.user,
            })
          );
        } else {
          ws.send(JSON.stringify({ type: "auth_error" }));
          ws.close();
        }
        break;
      }

      case "subscribe": {
        if (ws.userId && message.channelId) {
          subscribeToChannel(ws, message.channelId);
          ws.send(
            JSON.stringify({
              type: "subscribed",
              channelId: message.channelId,
            })
          );
        }
        break;
      }

      case "unsubscribe": {
        if (message.channelId) {
          unsubscribeFromChannel(ws, message.channelId);
          ws.send(
            JSON.stringify({
              type: "unsubscribed",
              channelId: message.channelId,
            })
          );
        }
        break;
      }
    }
  });

  ws.on("close", () => {
    removeConnection(ws);
  });
});
```

### Broadcasting

```typescript
export function broadcast(message: WSMessage, excludeUserId?: string) {
  const payload = JSON.stringify(message);

  if (message.channelId) {
    // Broadcast to channel subscribers
    const subscribers = channelConnections.get(message.channelId);
    if (subscribers) {
      subscribers.forEach((ws) => {
        if (ws.userId !== excludeUserId && ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
        }
      });
    }
  } else {
    // Broadcast to all connected users
    userConnections.forEach((ws, userId) => {
      if (userId !== excludeUserId && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    });
  }
}
```

**Usage:**

```typescript
// In message creation endpoint
broadcast(
  {
    type: "new_message",
    channelId: message.channelId,
    serverVersion: serverVer,
    data: messageData,
  },
  currentUser.id
); // Exclude message author
```

---

## Best Practices

### 1. Always Handle Reconnection

```typescript
// ✅ Good
ws.onclose = () => {
  setTimeout(reconnect, 3000);
};

// ❌ Bad - no reconnection
ws.onclose = () => {
  console.log("Disconnected");
};
```

### 2. Sync After Reconnect

```typescript
ws.onopen = () => {
  authenticate();
  // Fetch any changes missed during disconnect
  sync().catch(console.error);
};
```

### 3. Graceful Degradation

```typescript
// If WebSocket fails, fallback to polling
if (!wsConnected) {
  setInterval(() => {
    sync();
  }, 10000); // Poll every 10 seconds
}
```

### 4. Validate Messages

```typescript
// Server-side validation
const MessageSchema = z.object({
  type: z.enum(["auth", "subscribe", "unsubscribe"]),
  token: z.string().optional(),
  channelId: z.string().optional(),
});

ws.on("message", (data) => {
  try {
    const message = MessageSchema.parse(JSON.parse(data.toString()));
    handleMessage(message);
  } catch (error) {
    ws.send(
      JSON.stringify({ type: "error", message: "Invalid message format" })
    );
  }
});
```

### 5. Rate Limiting

```typescript
// Limit messages per connection
const messageCount = new Map<WebSocket, number>();

ws.on("message", () => {
  const count = messageCount.get(ws) || 0;
  if (count > 100) {
    // Max 100 messages per minute
    ws.send(JSON.stringify({ type: "rate_limited" }));
    return;
  }
  messageCount.set(ws, count + 1);
  setTimeout(() => {
    messageCount.set(ws, Math.max((messageCount.get(ws) || 0) - 1, 0));
  }, 60000);
});
```

---

## Security

### Authentication

- ✅ Require auth before any operations
- ✅ Validate session token on connection
- ✅ Auto-disconnect on auth failure

### Authorization

- ✅ Verify channel membership before subscribe
- ✅ Only broadcast to authorized users
- ✅ Check permissions for admin actions

### Input Validation

- ✅ Validate message format with Zod
- ✅ Sanitize string inputs
- ✅ Prevent injection attacks

### Rate Limiting

- ⚠️ TODO: Implement per-connection rate limiting
- ⚠️ TODO: Limit subscriptions per user

---

## Monitoring

### Metrics to Track

1. **Active Connections**

   ```typescript
   metrics.gauge("websocket.connections", wss.clients.size);
   ```

2. **Messages Per Second**

   ```typescript
   let messageCount = 0;
   setInterval(() => {
     metrics.gauge("websocket.messages_per_second", messageCount);
     messageCount = 0;
   }, 1000);
   ```

3. **Connection Duration**
   ```typescript
   const connectionTime = new Map<WebSocket, number>();
   ws.on("close", () => {
     const duration = Date.now() - (connectionTime.get(ws) || 0);
     metrics.histogram("websocket.connection_duration", duration);
   });
   ```

### Logging

```typescript
// Connection events
console.log("[WS] Connection opened", { userId, ip });
console.log("[WS] Connection closed", { userId, duration });

// Subscription events
console.log("[WS] Subscribed", { userId, channelId });
console.log("[WS] Unsubscribed", { userId, channelId });

// Broadcast events
console.log("[WS] Broadcasting", {
  type: message.type,
  channelId: message.channelId,
  subscriberCount: subscribers.size,
});
```

---

## Testing

### Manual Testing

```javascript
// Open browser console on http://localhost:4001
const ws = new WebSocket("ws://localhost:4000");

ws.onopen = () => {
  console.log("Connected");
  // Send auth
  ws.send(
    JSON.stringify({
      type: "auth",
      token: "YOUR_SESSION_TOKEN",
    })
  );
};

ws.onmessage = (event) => {
  console.log("Received:", JSON.parse(event.data));
};

// Subscribe to channel
ws.send(
  JSON.stringify({
    type: "subscribe",
    channelId: "ch_1",
  })
);

// Send message (via REST API)
// Watch for new_message event in ws.onmessage
```

### Integration Tests

```typescript
describe("WebSocket", () => {
  it("should broadcast new messages to subscribers", async () => {
    const client1 = new WebSocketClient();
    const client2 = new WebSocketClient();

    await client1.connect();
    await client2.connect();

    await client1.subscribe("ch_1");
    await client2.subscribe("ch_1");

    // Client 1 sends message via REST API
    const message = await client1.sendMessage("ch_1", "Hello!");

    // Client 2 should receive it via WebSocket
    const received = await client2.waitForMessage();
    expect(received.type).toBe("new_message");
    expect(received.data.id).toBe(message.id);
  });
});
```

---

## Scaling Considerations

### Problem: WebSocket Connections in Multi-Server Setup

```
┌─────────┐     ┌─────────┐
│ Server 1│     │ Server 2│
│ (WS)    │     │ (WS)    │
└─────────┘     └─────────┘
     │               │
     ├───────────────┤
   Client A      Client B
```

**Issue:** Client A connected to Server 1, Client B to Server 2. How to broadcast?

### Solution 1: Redis Pub/Sub

```typescript
import Redis from "ioredis";

const redis = new Redis();
const pub = new Redis();

// Subscribe to broadcast channel
redis.subscribe("sync_events");

redis.on("message", (channel, message) => {
  const event = JSON.parse(message);
  // Broadcast to local WebSocket connections
  broadcastLocal(event);
});

// Publish events
export function broadcast(message: WSMessage) {
  pub.publish("sync_events", JSON.stringify(message));
}
```

### Solution 2: Sticky Sessions

```nginx
upstream websocket_servers {
  ip_hash; # Same client always goes to same server
  server server1:4000;
  server server2:4000;
}
```

**Limitation:** Uneven load distribution if few clients with many connections.

---

## Future Enhancements

1. **Binary Protocol** - Reduce message size with Protocol Buffers or MessagePack
2. **Compression** - Per-message deflate extension
3. **Presence** - Track online/offline status
4. **Typing Indicators** - Real-time "User is typing..."
5. **Read Receipts** - Track message read status
6. **Push Notifications** - Web Push API for offline users

---

## Links

- [WebSocket API (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket)
- [ws library (npm)](https://github.com/websockets/ws)
- [Architecture](./architecture.md)
- [Sync Engine](./sync-engine.md)
