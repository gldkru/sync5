import { WebSocket, WebSocketServer } from "ws";
import type { IncomingMessage } from "http";
import { db } from "../db";
import { users, sessions, channelMembers } from "../db/schema";
import { eq, and, gt, isNull } from "drizzle-orm";

interface ExtendedWebSocket extends WebSocket {
  userId?: string;
  channels: Set<string>;
  isAlive: boolean;
}

// Store active connections
const channelConnections = new Map<string, Set<ExtendedWebSocket>>();
const userConnections = new Map<string, ExtendedWebSocket>();

let wss: WebSocketServer | null = null;

export interface WSMessage {
  type: string;
  channelId?: string;
  serverVersion?: number;
  data?: unknown;
  token?: string;
}

export function broadcast(message: WSMessage, excludeUserId?: string) {
  const payload = JSON.stringify(message);

  console.log(
    `[WS] Broadcasting: ${message.type} to channel ${message.channelId}`
  );
  console.log(
    `[WS] Channel subscribers:`,
    channelConnections.get(message.channelId ?? "")?.size ?? 0
  );

  if (message.channelId) {
    // Broadcast to channel subscribers
    const conns = channelConnections.get(message.channelId);
    if (conns) {
      conns.forEach((ws) => {
        if (ws.userId !== excludeUserId && ws.readyState === WebSocket.OPEN) {
          console.log(`[WS] Sending to user ${ws.userId}`);
          ws.send(payload);
        }
      });
    }
  } else {
    // Broadcast to all
    userConnections.forEach((ws, odUserId) => {
      if (odUserId !== excludeUserId && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    });
  }
}

export function subscribeToChannel(ws: ExtendedWebSocket, channelId: string) {
  if (!channelConnections.has(channelId)) {
    channelConnections.set(channelId, new Set());
  }
  channelConnections.get(channelId)!.add(ws);
  ws.channels.add(channelId);
}

export function unsubscribeFromChannel(
  ws: ExtendedWebSocket,
  channelId: string
) {
  channelConnections.get(channelId)?.delete(ws);
  ws.channels.delete(channelId);
}

export function addConnection(ws: ExtendedWebSocket, userId: string) {
  ws.userId = userId;
  ws.channels = new Set();
  ws.isAlive = true;
  userConnections.set(userId, ws);
}

export function removeConnection(ws: ExtendedWebSocket) {
  if (ws.userId) {
    userConnections.delete(ws.userId);
    ws.channels.forEach((channelId) => {
      channelConnections.get(channelId)?.delete(ws);
    });
  }
}

export async function authenticateWebSocket(token: string): Promise<{
  userId: string;
  user: { id: string; name: string; email: string };
} | null> {
  try {
    if (!token || token.length === 0) {
      return null;
    }

    // Verify session exists and is not expired
    const session = await db
      .select({
        user: {
          id: users.id,
          name: users.name,
          email: users.email,
        },
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.token, token))
      .get();

    if (session && session.expiresAt > new Date()) {
      return {
        userId: session.user.id,
        user: session.user,
      };
    }
    return null;
  } catch (e) {
    console.error("WebSocket auth error:", e);
    return null;
  }
}

export function setupWebSocketServer(server: import("http").Server) {
  wss = new WebSocketServer({ server });

  // Heartbeat interval
  const interval = setInterval(() => {
    wss?.clients.forEach((ws) => {
      const extWs = ws as ExtendedWebSocket;
      if (!extWs.isAlive) {
        removeConnection(extWs);
        return extWs.terminate();
      }
      extWs.isAlive = false;
      extWs.ping();
    });
  }, 30000);

  wss.on("close", () => {
    clearInterval(interval);
  });

  wss.on("connection", async (ws: ExtendedWebSocket, req: IncomingMessage) => {
    ws.channels = new Set();
    ws.isAlive = true;

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    ws.on("message", async (data) => {
      try {
        const message = JSON.parse(data.toString());

        switch (message.type) {
          case "auth": {
            const result = await authenticateWebSocket(message.token);
            if (result) {
              addConnection(ws, result.userId);

              // Auto-subscribe to all user's channels
              try {
                const memberships = await db
                  .select({ channelId: channelMembers.channelId })
                  .from(channelMembers)
                  .where(
                    and(
                      eq(channelMembers.userId, result.userId),
                      isNull(channelMembers.deletedAt)
                    )
                  );

                memberships.forEach((m) => {
                  subscribeToChannel(ws, m.channelId);
                  console.log(
                    `[WS] Auto-subscribed user ${result.userId} to ${m.channelId}`
                  );
                });
              } catch (err) {
                console.error("[WS] Auto-subscribe failed:", err);
              }

              ws.send(
                JSON.stringify({ type: "auth_success", user: result.user })
              );
            } else {
              ws.send(JSON.stringify({ type: "auth_error" }));
              ws.close();
            }
            break;
          }
          case "subscribe": {
            console.log(
              `[WS] Subscribe request for channel ${message.channelId} from user ${ws.userId}`
            );

            // Attempt to authenticate if token is provided and user is not authenticated
            if (!ws.userId && message.token) {
              try {
                const result = await authenticateWebSocket(message.token);
                if (result) {
                  addConnection(ws, result.userId);
                  console.log(
                    `[WS] Authenticated user ${result.userId} via subscribe message`
                  );
                  ws.send(
                    JSON.stringify({ type: "auth_success", user: result.user })
                  );
                }
              } catch (err) {
                console.error("[WS] Auth via subscribe failed:", err);
              }
            }

            if (ws.userId && message.channelId) {
              subscribeToChannel(ws, message.channelId);
              ws.send(
                JSON.stringify({
                  type: "subscribed",
                  channelId: message.channelId,
                })
              );
            } else {
              console.log(
                `[WS] Subscribe failed: userId=${ws.userId}, channelId=${message.channelId}`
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
      } catch (err) {
        console.error("WebSocket message error:", err);
      }
    });

    ws.on("close", () => {
      removeConnection(ws);
    });

    ws.on("error", (err) => {
      console.error("WebSocket error:", err);
      removeConnection(ws);
    });
  });

  return wss;
}

export { channelConnections, userConnections, wss };
