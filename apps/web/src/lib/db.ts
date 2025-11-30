import Dexie, { type EntityTable } from "dexie";

// Local database types
export interface LocalChannel {
  id: string;
  name: string;
  description: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  channelVersion: number;
  deleted: boolean;
  // Local-only fields
  pendingSync?: number; // 0 or 1
  localUpdatedAt?: number;
}

export interface LocalChannelMember {
  id: string;
  channelId: string;
  userId: string;
  role: string;
  joinedAt: string;
  channelMemberVersion: number;
  deleted: boolean;
  user?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface LocalMessage {
  id: string;
  channelId: string;
  userId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  messageVersion: number;
  deleted: boolean;
  user?: {
    id: string;
    name: string;
  };
  // Local-only fields
  pendingSync?: number; // 0 or 1
  localId?: string; // For optimistic updates
  localUpdatedAt?: number;
}

export interface LocalUser {
  id: string;
  email: string;
  name: string;
}

export interface SyncMetadata {
  id: string;
  lastSyncedVersion: number;
  lastSyncedAt: number;
}

// Dexie database
class SyncDatabase extends Dexie {
  channels!: EntityTable<LocalChannel, "id">;
  channelMembers!: EntityTable<LocalChannelMember, "id">;
  messages!: EntityTable<LocalMessage, "id">;
  users!: EntityTable<LocalUser, "id">;
  syncMetadata!: EntityTable<SyncMetadata, "id">;

  constructor() {
    super("sync5-chat");

    this.version(3).stores({
      channels: "id, name, channelVersion, deleted, pendingSync",
      channelMembers: "id, channelId, userId, channelMemberVersion, deleted",
      messages:
        "id, channelId, userId, createdAt, messageVersion, deleted, pendingSync",
      users: "id, email",
      syncMetadata: "id",
    });
  }
}

export const db = new SyncDatabase();

// Helper functions
export async function getLastSyncedVersion(): Promise<number> {
  const meta = await db.syncMetadata.get("global");
  return meta?.lastSyncedVersion ?? 0;
}

export async function setLastSyncedVersion(version: number): Promise<void> {
  await db.syncMetadata.put({
    id: "global",
    lastSyncedVersion: version,
    lastSyncedAt: Date.now(),
  });
  console.log("[DB] setLastSyncedVersion wrote:", version);
}

export async function clearLocalDatabase(): Promise<void> {
  await Promise.all([
    db.channels.clear(),
    db.channelMembers.clear(),
    db.messages.clear(),
    db.users.clear(),
    db.syncMetadata.clear(),
  ]);
}

// Apply sync changes from server
export async function applySyncChanges(
  changes: Array<{
    entity: string;
    recordId: string;
    data: Record<string, unknown>;
    deleted: boolean;
  }>
): Promise<void> {
  await db.transaction(
    "rw",
    [db.channels, db.channelMembers, db.messages],
    async () => {
      for (const change of changes) {
        const { entity, recordId, data, deleted } = change;

        switch (entity) {
          case "channel": {
            const existing = await db.channels.get(recordId);
            // Only update if server version is newer
            if (
              !existing ||
              (data.channelVersion as number) > existing.channelVersion
            ) {
              await db.channels.put({
                id: recordId,
                name: data.name as string,
                description: data.description as string | null,
                createdBy: data.createdBy as string,
                createdAt: data.createdAt as string,
                updatedAt: data.updatedAt as string,
                channelVersion: data.channelVersion as number,
                deleted,
              });
            }
            break;
          }
          case "channel_member": {
            const existing = await db.channelMembers.get(recordId);
            if (
              !existing ||
              (data.channelMemberVersion as number) >
                existing.channelMemberVersion
            ) {
              await db.channelMembers.put({
                id: recordId,
                channelId: data.channelId as string,
                userId: data.userId as string,
                role: data.role as string,
                joinedAt: data.joinedAt as string,
                channelMemberVersion: data.channelMemberVersion as number,
                deleted,
                user: data.user as LocalChannelMember["user"],
              });
            }
            break;
          }
          case "message": {
            const existing = await db.messages.get(recordId);
            // Skip if local pending sync and server version not newer
            if (existing?.pendingSync && !deleted) {
              const serverVersion = data.messageVersion as number;
              const localVersion = existing.messageVersion;

              if (serverVersion <= localVersion) {
                continue; // Keep local pending message
              }
              console.log(
                `[Conflict] Message ${recordId}: server version ${serverVersion} > local ${localVersion}, accepting server`
              );
            }

            if (
              !existing ||
              (data.messageVersion as number) > existing.messageVersion
            ) {
              await db.messages.put({
                id: recordId,
                channelId: data.channelId as string,
                userId: data.userId as string,
                content: data.content as string,
                createdAt: data.createdAt as string,
                updatedAt: data.updatedAt as string,
                messageVersion: data.messageVersion as number,
                deleted,
                user: data.user as LocalMessage["user"],
                pendingSync: 0,
              });
            }
            break;
          }
        }
      }
    }
  );
}

// Get pending messages that need to be synced
export async function getPendingMessages(): Promise<LocalMessage[]> {
  return db.messages.where("pendingSync").equals(1).toArray();
}
