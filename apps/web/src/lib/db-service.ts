import {
  type LocalChannel,
  type LocalChannelMember,
  type LocalMessage,
  type LocalUser,
} from "./db";

// Sync change operations for applySyncChanges
export interface SyncChange {
  entity: "channel" | "channel_member" | "message";
  recordId: string;
  data: Record<string, unknown>;
  deleted: boolean;
}

export interface DBService {
  // Sync metadata
  getLastSyncedVersion(): Promise<number>;
  setLastSyncedVersion(version: number): Promise<void>;

  // Pending messages
  getPendingMessages(): Promise<LocalMessage[]>;
  countPendingMessages(): Promise<number>;

  // Pending channels
  getPendingChannels(): Promise<LocalChannel[]>;
  countPendingChannels(): Promise<number>;

  // Messages
  saveMessage(message: LocalMessage): Promise<void>;
  updateMessage(id: string, updates: Partial<LocalMessage>): Promise<void>;
  deleteMessage(id: string): Promise<void>;
  getMessagesByChannel(channelId: string): Promise<LocalMessage[]>;

  // Channels
  getChannel(id: string): Promise<LocalChannel | undefined>;
  saveChannel(channel: LocalChannel): Promise<void>;
  getChannels(): Promise<LocalChannel[]>;
  deleteChannel(id: string): Promise<void>;

  // Channel members
  saveChannelMember(member: LocalChannelMember): Promise<void>;
  deleteChannelMember(id: string): Promise<void>;

  // Users
  saveUser(user: LocalUser): Promise<void>;
  getUser(id: string): Promise<LocalUser | undefined>;

  // Sync operations
  applySyncChanges(changes: SyncChange[]): Promise<void>;

  // Database management
  clearDatabase(): Promise<void>;
}
