import { create } from "zustand";
import { dbService } from "../lib/dexie-db-service";
import type { SyncChange } from "../lib/db-service";

const API_BASE = "http://localhost:4000";

export type SyncStatus = "idle" | "syncing" | "error" | "offline";

interface SyncState {
  status: SyncStatus;
  lastSyncedVersion: number;
  lastSyncedAt: number | null;
  error: string | null;
  isOnline: boolean;
  pendingChanges: number;
  _initialized: boolean; // Internal flag to prevent multiple initializations
  _syncing: boolean; // Internal flag to prevent concurrent syncs
  _refreshCallbacks: Set<() => void>; // Internal refresh callbacks

  // Actions
  setStatus: (status: SyncStatus) => void;
  setOnline: (isOnline: boolean) => void;
  sync: (channelId?: string) => Promise<void>;
  syncPendingMessages: () => Promise<void>;
  syncPendingChannels: () => Promise<void>;
  initialize: () => Promise<void>;
  addRefreshCallback: (callback: () => void) => void;
  removeRefreshCallback: (callback: () => void) => void;
}

export const useSyncStore = create<SyncState>((set, get) => ({
  status: "idle",
  lastSyncedVersion: 0,
  lastSyncedAt: null,
  error: null,
  isOnline: navigator.onLine,
  pendingChanges: 0,
  _initialized: false, // Internal flag to prevent multiple initializations
  _syncing: false, // Internal flag to prevent concurrent syncs
  _refreshCallbacks: new Set<() => void>(), // Internal refresh callbacks

  setStatus: (status) => set({ status }),
  setOnline: (isOnline) =>
    set((state) => ({
      ...state,
      isOnline,
      status: isOnline
        ? state.status === "offline"
          ? "idle"
          : state.status
        : "offline",
    })),

  addRefreshCallback: (callback: () => void) => {
    const callbacks = get()._refreshCallbacks;
    callbacks.add(callback);
    set({ _refreshCallbacks: callbacks });
  },

  removeRefreshCallback: (callback: () => void) => {
    const callbacks = get()._refreshCallbacks;
    callbacks.delete(callback);
    set({ _refreshCallbacks: callbacks });
  },

  initialize: async () => {
    // Prevent multiple initializations
    if (get()._initialized) {
      console.log("[Sync] initialize() already called, skipping");
      return;
    }

    console.log("[Sync] initialize() called");
    const lastSyncedVersion = await dbService.getLastSyncedVersion();
    console.log("[Sync] Loaded lastSyncedVersion:", lastSyncedVersion);
    set({ lastSyncedVersion, _initialized: true });
    console.log(
      "[Sync] initialize() set store lastSyncedVersion to:",
      lastSyncedVersion
    );

    // Count pending changes
    const pendingMessages = await dbService.countPendingMessages();
    const pendingChannels = await dbService.countPendingChannels();
    set({ pendingChanges: pendingMessages + pendingChannels });

    // Listen for online/offline events
    window.addEventListener("online", () => {
      console.log("[Sync] Browser online event");
      get().setOnline(true);
      // Try to sync once when connection is restored
      get()
        .sync()
        .catch((error) => {
          console.error("[Sync] Auto-sync on online failed:", error);
        });
    });
    window.addEventListener("offline", () => {
      console.log("[Sync] Browser offline event");
      get().setOnline(false);
    });
  },

  sync: async (channelId?: string) => {
    // Synchronous guard to prevent concurrent syncs
    if (get()._syncing) {
      console.log("[Sync] Sync already in progress, skipping");
      return;
    }

    set({ _syncing: true });

    try {
      const state = get();
      console.log(
        "[Sync] sync() called with lastSyncedVersion:",
        state.lastSyncedVersion
      );

      // Дополнительно сверяемся с navigator.onLine
      const reallyOnline =
        typeof navigator !== "undefined" ? navigator.onLine : state.isOnline;

      if (!reallyOnline) {
        console.warn("[Sync] sync() called while offline");
        set({ isOnline: false, status: "offline", _syncing: false });
        return;
      }

      if (!state.isOnline && reallyOnline) {
        // Стор думает, что мы оффлайн, но браузер уже онлайн — синхронизируем
        set({ isOnline: true, status: "idle" });
      }

      set({ status: "syncing", error: null });

      // First sync pending channels (must exist before messages)
      await get().syncPendingChannels();

      // Then sync pending messages
      await get().syncPendingMessages();

      // Then fetch changes from server - read fresh state
      let hasMore = true;
      let currentSince = get().lastSyncedVersion;

      while (hasMore) {
        const url = new URL(`${API_BASE}/api/sync`);
        url.searchParams.set("since", currentSince.toString());
        if (channelId) {
          url.searchParams.set("channelId", channelId);
        }

        const response = await fetch(url.toString(), {
          credentials: "include",
        });

        if (!response.ok) {
          throw new Error(`Sync failed: ${response.statusText}`);
        }

        const data = await response.json();
        const { toVersion, changes, hasMore: serverHasMore } = data;

        console.log(
          "[Sync] Server response toVersion:",
          toVersion,
          "changes:",
          changes.length,
          "hasMore:",
          serverHasMore
        );

        // Apply changes to local database
        if (changes.length > 0) {
          const syncChanges: SyncChange[] = changes.map(
            (change: {
              entity: string;
              recordId: string;
              data: Record<string, unknown>;
              deleted: boolean;
            }) => ({
              entity: change.entity,
              recordId: change.recordId,
              data: change.data,
              deleted: change.deleted,
            })
          );
          await dbService.applySyncChanges(syncChanges);
        }

        // Update sync metadata
        await dbService.setLastSyncedVersion(toVersion);
        console.log("[Sync] Saved lastSyncedVersion:", toVersion);

        // Update loop variables
        currentSince = toVersion;
        hasMore = !!serverHasMore;

        // Update store
        set({
          lastSyncedVersion: toVersion,
          lastSyncedAt: Date.now(),
        });
      }

      set({
        status: "idle",
      });

      // Trigger refresh callbacks after successful sync
      const callbacks = get()._refreshCallbacks;
      callbacks.forEach((callback) => {
        try {
          callback();
        } catch (error) {
          console.error("[Sync] Refresh callback error:", error);
        }
      });
    } catch (error) {
      console.error("[Sync] Sync error:", error);
      set({
        status: "error",
        error: error instanceof Error ? error.message : "Sync failed",
      });
    } finally {
      set({ _syncing: false });
    }
  },

  syncPendingMessages: async () => {
    const pendingMessages = await dbService.getPendingMessages();
    console.log("[Sync] Found pending messages:", pendingMessages.length);

    let maxServerVersion = 0;

    for (const message of pendingMessages) {
      try {
        const response = await fetch(
          `${API_BASE}/api/channels/${message.channelId}/messages`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({ content: message.content }),
          }
        );

        if (response.ok) {
          const serverMessage = await response.json();

          // Check if message already exists (e.g. from WebSocket)
          const existing = await dbService.getMessagesByChannel(
            serverMessage.channelId
          );
          const alreadyExists = existing.some((m) => m.id === serverMessage.id);

          await dbService.deleteMessage(message.id);

          if (!alreadyExists) {
            await dbService.saveMessage({
              ...serverMessage,
              deleted: false,
              pendingSync: 0,
            });
          } else {
            // If it exists, we might want to ensure it's up to date, but usually WS is faster
            // Just to be safe, we can update it if our server response is newer (unlikely but possible)
            // For now, we assume WS or existing record is fine.
            console.log(
              "[Sync] Message already exists, skipping save:",
              serverMessage.id
            );
          }

          // Track the highest server version from synced messages
          if (serverMessage.lastWriteServerVersion > maxServerVersion) {
            maxServerVersion = serverMessage.lastWriteServerVersion;
          }
        } else {
          console.error(
            "[Sync] Failed to sync message, server responded with:",
            response.status,
            response.statusText
          );
        }
      } catch (error) {
        console.error("[Sync] Failed to sync message:", error);
      }
    }

    // Do NOT update store version here to avoid skipping other users' changes
    // The version will be updated during the next full sync()
    if (maxServerVersion > 0) {
      console.log(
        "[Sync] Synced pending messages up to version:",
        maxServerVersion
      );
    }

    // Update pending changes count
    const remainingMessages = await dbService.countPendingMessages();
    const remainingChannels = await dbService.countPendingChannels();
    set({ pendingChanges: remainingMessages + remainingChannels });
  },

  syncPendingChannels: async () => {
    const pendingChannels = await dbService.getPendingChannels();
    console.log("[Sync] Found pending channels:", pendingChannels.length);

    let maxServerVersion = 0;

    for (const channel of pendingChannels) {
      try {
        const response = await fetch(`${API_BASE}/api/channels`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ name: channel.name }),
        });

        if (response.ok) {
          const serverChannel = await response.json();

          // Update any messages that were created in this channel while it was pending
          await dbService.updateMessagesChannelId(channel.id, serverChannel.id);

          // Delete temp channel and put server channel to avoid duplicates
          await dbService.deleteChannel(channel.id);
          await dbService.saveChannel({
            ...serverChannel,
            deleted: false,
            pendingSync: 0,
          });

          // Track the highest server version from synced channels
          if (serverChannel.lastWriteServerVersion > maxServerVersion) {
            maxServerVersion = serverChannel.lastWriteServerVersion;
          }
        } else {
          console.error(
            "[Sync] Failed to sync channel, server responded with:",
            response.status,
            response.statusText
          );
        }
      } catch (error) {
        console.error("[Sync] Failed to sync channel:", error);
      }
    }

    // Do NOT update store version here to avoid skipping other users' changes
    // The version will be updated during the next full sync()
    if (maxServerVersion > 0) {
      console.log(
        "[Sync] Synced pending channels up to version:",
        maxServerVersion
      );
    }

    // Update pending changes count
    const remainingMessages = await dbService.countPendingMessages();
    const remainingChannels = await dbService.countPendingChannels();
    set({ pendingChanges: remainingMessages + remainingChannels });
  },
}));
