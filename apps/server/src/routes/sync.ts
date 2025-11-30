import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { db, getCurrentServerVersion } from "../db";
import { channels, channelMembers, messages, users } from "../db/schema";
import { eq, and, gt, gte, isNull, or, inArray, desc } from "drizzle-orm";
import type { Session } from "../lib/auth";

type Variables = {
  user: Session["user"];
  session: Session["session"];
};

const app = new OpenAPIHono<{ Variables: Variables }>();

// Schema definitions for sync response
const SyncChangeSchema = z.object({
  entity: z.enum(["channel", "channel_member", "message", "user"]),
  recordId: z.string(),
  data: z.record(z.unknown()),
  deleted: z.boolean(),
});

const SyncResponseSchema = z.object({
  toVersion: z.number(),
  changes: z.array(SyncChangeSchema),
  hasMore: z.boolean().optional(),
});

// Sync endpoint
const syncRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Sync"],
  summary: "Get all changes since a specific server version",
  request: {
    query: z.object({
      since: z.string().optional().default("0"),
      channelId: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "Sync changes",
      content: {
        "application/json": {
          schema: SyncResponseSchema,
        },
      },
    },
  },
});

app.openapi(syncRoute, async (c) => {
  const user = c.get("user");
  const { since, channelId } = c.req.valid("query");
  const sinceVersion = parseInt(since);

  const currentVersion = getCurrentServerVersion();
  const changes: z.infer<typeof SyncChangeSchema>[] = [];

  // Get user's channel memberships (both active and deleted)
  const userMemberships = await db
    .select({
      channelId: channelMembers.channelId,
      deletedAt: channelMembers.deletedAt,
    })
    .from(channelMembers)
    .where(eq(channelMembers.userId, user.id));

  const allChannelIds = userMemberships.map((m) => m.channelId);
  const activeChannelIds = userMemberships
    .filter((m) => !m.deletedAt)
    .map((m) => m.channelId);

  // If specific channel requested, filter to that channel
  // But we need to know if we are allowed to see it (must be in allChannelIds at least)
  let targetAllChannelIds = allChannelIds;
  let targetActiveChannelIds = activeChannelIds;

  if (channelId) {
    if (!allChannelIds.includes(channelId)) {
      return c.json({ toVersion: currentVersion, changes: [] });
    }
    targetAllChannelIds = [channelId];
    targetActiveChannelIds = activeChannelIds.includes(channelId)
      ? [channelId]
      : [];
  }

  if (targetAllChannelIds.length === 0) {
    return c.json({ toVersion: currentVersion, changes: [] });
  }

  // Fetch changed channels (only for active memberships)
  if (targetActiveChannelIds.length > 0) {
    const changedChannels = await db
      .select()
      .from(channels)
      .where(
        and(
          inArray(channels.id, targetActiveChannelIds),
          gt(channels.lastWriteServerVersion, sinceVersion)
        )
      )
      .orderBy(desc(channels.lastWriteServerVersion));

    for (const channel of changedChannels) {
      changes.push({
        entity: "channel",
        recordId: channel.id,
        data: {
          id: channel.id,
          name: channel.name,
          description: channel.description,
          createdBy: channel.createdBy,
          createdAt: channel.createdAt.toISOString(),
          updatedAt: channel.updatedAt.toISOString(),
          lastWriteServerVersion: channel.lastWriteServerVersion,
        },
        deleted: !!channel.deletedAt,
      });
    }
  }

  // Fetch changed channel members (for ALL memberships, so we see our own deletion)
  if (targetAllChannelIds.length > 0) {
    const changedMembers = await db
      .select({
        member: channelMembers,
        user: {
          id: users.id,
          name: users.name,
          email: users.email,
        },
      })
      .from(channelMembers)
      .innerJoin(users, eq(users.id, channelMembers.userId))
      .where(
        and(
          inArray(channelMembers.channelId, targetAllChannelIds),
          gt(channelMembers.lastWriteServerVersion, sinceVersion)
        )
      )
      .orderBy(desc(channelMembers.lastWriteServerVersion));

    for (const { member, user: memberUser } of changedMembers) {
      changes.push({
        entity: "channel_member",
        recordId: member.id,
        data: {
          id: member.id,
          channelId: member.channelId,
          userId: member.userId,
          role: member.role,
          joinedAt: member.joinedAt.toISOString(),
          lastWriteServerVersion: member.lastWriteServerVersion,
          user: memberUser,
        },
        deleted: !!member.deletedAt,
      });
    }
  }

  // Fetch changed messages (only for ACTIVE memberships, filtered by joinedAt)
  if (targetActiveChannelIds.length > 0) {
    // JOIN с channelMembers для фильтрации по joinedAt
    // Пользователь видит только сообщения, созданные после его вступления в канал
    const changedMessages = await db
      .select({
        message: messages,
        user: {
          id: users.id,
          name: users.name,
        },
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.userId))
      .innerJoin(
        channelMembers,
        and(
          eq(channelMembers.channelId, messages.channelId),
          eq(channelMembers.userId, user.id),
          isNull(channelMembers.deletedAt)
        )
      )
      .where(
        and(
          inArray(messages.channelId, targetActiveChannelIds),
          gt(messages.lastWriteServerVersion, sinceVersion),
          // Фильтр: только сообщения созданные после вступления пользователя
          gte(messages.createdAt, channelMembers.joinedAt)
        )
      )
      .orderBy(desc(messages.lastWriteServerVersion));

    for (const { message, user: msgUser } of changedMessages) {
      changes.push({
        entity: "message",
        recordId: message.id,
        data: {
          id: message.id,
          channelId: message.channelId,
          userId: message.userId,
          content: message.content,
          createdAt: message.createdAt.toISOString(),
          updatedAt: message.updatedAt.toISOString(),
          lastWriteServerVersion: message.lastWriteServerVersion,
          user: msgUser,
        },
        deleted: !!message.deletedAt,
      });
    }
  }

  // Sort changes by version (already sorted at DB level, but ensure correct order across entities)
  changes.sort((a, b) => {
    const aVersion = (a.data.lastWriteServerVersion as number) || 0;
    const bVersion = (b.data.lastWriteServerVersion as number) || 0;
    return aVersion - bVersion;
  });

  // Apply limit (already limited at DB level per entity, but apply overall limit)
  const limit = 1000;
  const hasMore = changes.length > limit;
  const paginatedChanges = changes.slice(0, limit);

  // If we have more changes, the toVersion should be the last version in the current batch
  // Otherwise it's the current server version
  const lastChangeVersion =
    paginatedChanges.length > 0
      ? paginatedChanges[paginatedChanges.length - 1].data
          .lastWriteServerVersion || 0
      : currentVersion;

  const responseToVersion = hasMore ? lastChangeVersion : currentVersion;

  return c.json({
    toVersion: responseToVersion,
    changes: paginatedChanges,
    hasMore,
  });
});

// Get current server version
const versionRoute = createRoute({
  method: "get",
  path: "/version",
  tags: ["Sync"],
  summary: "Get current server version",
  responses: {
    200: {
      description: "Current server version",
      content: {
        "application/json": {
          schema: z.object({
            version: z.number(),
          }),
        },
      },
    },
  },
});

app.openapi(versionRoute, async (c) => {
  const version = getCurrentServerVersion();
  return c.json({ version });
});

export default app;
