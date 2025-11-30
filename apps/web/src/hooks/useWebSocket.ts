import { useEffect, useRef, useCallback, useState } from "react";
import { useSyncStore } from "../stores/sync";
import { applySyncChanges } from "../lib/db";

const WS_URL = "ws://localhost:4000";

interface WSMessage {
  type: string;
  channelId?: string;
  serverVersion?: number;
  data?: unknown;
  token?: string;
}

export function useWebSocket(token: string | null) {
  const wsRef = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [subscribedChannels, setSubscribedChannels] = useState<Set<string>>(
    new Set()
  );
  const reconnectTimeoutRef = useRef<number | null>(null);
  const connectRef = useRef<() => void>(() => {});
  const sync = useSyncStore((state) => state.sync);

  // Deduplication: track processed event versions
  const processedVersionsRef = useRef<Map<string, number>>(new Map());
  const maxProcessedVersions = 1000; // Limit memory usage

  const connect = useCallback(() => {
    if (!token || wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }

    const ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      console.log("WebSocket connected");
      // Authenticate
      ws.send(JSON.stringify({ type: "auth", token }));
    };

    ws.onmessage = async (event) => {
      try {
        const message: WSMessage = JSON.parse(event.data);

        switch (message.type) {
          case "auth_success":
            setIsConnected(true);
            console.log("WebSocket authenticated");

            // Clear processed versions on reconnect to avoid conflicts
            processedVersionsRef.current.clear();

            // Resubscribe to channels
            setSubscribedChannels((current) => {
              current.forEach((channelId) => {
                console.log(`[WS] Resubscribing to ${channelId}`);
                ws.send(
                  JSON.stringify({ type: "subscribe", channelId, token })
                );
              });
              return current;
            });
            break;

          case "auth_error":
            console.error("WebSocket auth failed");
            ws.close();
            break;

          case "subscribed":
            console.log("Subscribed to channel:", message.channelId);
            setSubscribedChannels((prev) => {
              const next = new Set(prev);
              if (message.channelId) next.add(message.channelId);
              return next;
            });
            break;

          case "unsubscribed":
            setSubscribedChannels((prev) => {
              const next = new Set(prev);
              if (message.channelId) next.delete(message.channelId);
              return next;
            });
            break;

          case "new_message":
          case "message_updated":
          case "message_deleted": {
            // Deduplication: check if we've already processed this event
            if (message.data && message.channelId && message.serverVersion) {
              const messageId = (message.data as { id: string }).id;
              const eventKey = `${message.type}_${messageId}`;
              const processedVersions = processedVersionsRef.current;

              const lastProcessedVersion = processedVersions.get(eventKey) || 0;
              if (message.serverVersion <= lastProcessedVersion) {
                console.log(
                  `[WS] Skipping duplicate event: ${eventKey} version ${message.serverVersion} <= ${lastProcessedVersion}`
                );
                break;
              }

              // Mark as processed
              processedVersions.set(eventKey, message.serverVersion);

              // Clean up old versions to prevent memory leaks
              if (processedVersions.size > maxProcessedVersions) {
                const entries = Array.from(processedVersions.entries());
                entries.sort((a, b) => b[1] - a[1]); // Sort by version descending
                const toKeep = entries.slice(0, maxProcessedVersions * 0.8); // Keep 80%
                processedVersionsRef.current = new Map(toKeep);
              }

              // Apply the change to local database
              const change = {
                entity: "message" as const,
                recordId: messageId,
                data: message.data as Record<string, unknown>,
                deleted: message.type === "message_deleted",
              };
              await applySyncChanges([change]);

              console.log(
                `[WS] Applied ${message.type} for message ${messageId} version ${message.serverVersion}`
              );
            }
            break;
          }

          case "sync_required":
            // Server is telling us we need to sync
            sync(message.channelId);
            break;
        }
      } catch (error) {
        console.error("WebSocket message error:", error);
      }
    };

    ws.onclose = () => {
      console.log("WebSocket disconnected");
      setIsConnected(false);
      wsRef.current = null;

      // Attempt reconnect after 3 seconds
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      reconnectTimeoutRef.current = window.setTimeout(() => {
        connectRef.current();
        // Trigger sync after reconnect attempt
        sync().catch((err) => console.error("[WS] Auto-sync failed:", err));
      }, 3000);
    };

    ws.onerror = (error) => {
      console.error("WebSocket error:", error);
    };

    wsRef.current = ws;
  }, [token, sync]);

  // Update ref
  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
    }
    wsRef.current?.close();
    wsRef.current = null;
    setIsConnected(false);
  }, []);

  const subscribeToChannel = useCallback(
    (channelId: string) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        console.log(`[WS] Sending subscribe for channel ${channelId}`);
        wsRef.current.send(
          JSON.stringify({ type: "subscribe", channelId, token })
        );
      } else {
        console.warn(
          `[WS] Cannot subscribe to ${channelId}, WS state: ${wsRef.current?.readyState}`
        );
      }
    },
    [token]
  );

  const unsubscribeFromChannel = useCallback((channelId: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "unsubscribe", channelId }));
    }
  }, []);

  useEffect(() => {
    if (token) {
      connect();
    } else {
      disconnect();
    }

    return () => {
      disconnect();
    };
  }, [token, connect, disconnect]);

  return {
    isConnected,
    subscribedChannels,
    subscribeToChannel,
    unsubscribeFromChannel,
  };
}
