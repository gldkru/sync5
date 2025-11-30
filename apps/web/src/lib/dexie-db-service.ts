import {
  db,
  type LocalChannel,
  type LocalChannelMember,
  type LocalMessage,
  type LocalUser,
} from "./db";
import type { DBService, SyncChange } from "./db-service";

export class DexieDBService implements DBService {
  // Sync metadata
  async getLastSyncedVersion(): Promise<number> {
    const meta = await db.syncMetadata.get("global");
    return meta?.lastSyncedVersion ?? 0;
  }

  async setLastSyncedVersion(version: number): Promise<void> {
    await db.syncMetadata.put({
      id: "global",
      lastSyncedVersion: version,
      lastSyncedAt: Date.now(),
    });
  }

  // Pending messages
  async getPendingMessages(): Promise<LocalMessage[]> {
    return await db.messages.where("pendingSync").equals(1).sortBy("createdAt");
  }

  async countPendingMessages(): Promise<number> {
    return await db.messages.where("pendingSync").equals(1).count();
  }

  // Pending channels
  async getPendingChannels(): Promise<LocalChannel[]> {
    return await db.channels.where("pendingSync").equals(1).sortBy("createdAt");
  }

  async countPendingChannels(): Promise<number> {
    return await db.channels.where("pendingSync").equals(1).count();
  }

  // Messages
  async saveMessage(message: LocalMessage): Promise<void> {
    await db.messages.put(message);
  }

  async updateMessage(
    id: string,
    updates: Partial<LocalMessage>
  ): Promise<void> {
    await db.messages.update(id, updates);
  }

  async deleteMessage(id: string): Promise<void> {
    await db.messages.delete(id);
  }

  async getMessagesByChannel(channelId: string): Promise<LocalMessage[]> {
    return await db.messages
      .where("channelId")
      .equals(channelId)
      .filter((m) => !m.deleted)
      .sortBy("createdAt");
  }

  async updateMessagesChannelId(
    oldChannelId: string,
    newChannelId: string
  ): Promise<void> {
    await db.messages
      .where("channelId")
      .equals(oldChannelId)
      .modify({ channelId: newChannelId });
  }

  // Channels
  async getChannel(id: string): Promise<LocalChannel | undefined> {
    return await db.channels.get(id);
  }

  async saveChannel(channel: LocalChannel): Promise<void> {
    await db.channels.put(channel);
  }

  async getChannels(): Promise<LocalChannel[]> {
    return await db.channels.filter((c) => !c.deleted).toArray();
  }

  async deleteChannel(id: string): Promise<void> {
    await db.channels.delete(id);
  }

  // Channel members
  async saveChannelMember(member: LocalChannelMember): Promise<void> {
    await db.channelMembers.put(member);
  }

  async deleteChannelMember(id: string): Promise<void> {
    await db.channelMembers.delete(id);
  }

  // Users
  async saveUser(user: LocalUser): Promise<void> {
    await db.users.put(user);
  }

  async getUser(id: string): Promise<LocalUser | undefined> {
    return await db.users.get(id);
  }

  // Sync operations
  async applySyncChanges(changes: SyncChange[]): Promise<void> {
    await db.transaction(
      "rw",
      [db.channels, db.channelMembers, db.messages],
      async () => {
        for (const change of changes) {
          const { entity, recordId, data, deleted } = change;

          switch (entity) {
            case "channel": {
              const existing = await db.channels.get(recordId);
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
              if (existing?.pendingSync === 1 && !deleted) {
                // Conflict resolution for pending messages
                const serverVersion = data.messageVersion as number;
                const localVersion = existing.messageVersion;

                if (serverVersion <= localVersion) {
                  // Server version is older or same, keep local pending message
                  continue;
                }

                // Server version is newer, accept server change and mark local as resolved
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

  // Database management
  async clearDatabase(): Promise<void> {
    await Promise.all([
      db.channels.clear(),
      db.channelMembers.clear(),
      db.messages.clear(),
      db.users.clear(),
      db.syncMetadata.clear(),
    ]);
  }
}

// Export singleton instance
export const dbService = new DexieDBService();
