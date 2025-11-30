import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { db, incrementServerVersion } from "../db";
import { channels, channelMembers, users, messages } from "../db/schema";
import { eq, and, isNull, sql, count } from "drizzle-orm";
import { nanoid } from "../lib/utils";
import type { Session } from "../lib/auth";

type Variables = {
  user: Session["user"];
  session: Session["session"];
};

const app = new OpenAPIHono<{ Variables: Variables }>();

// Schema definitions
const ChannelSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastWriteServerVersion: z.number(),
  deletedAt: z.string().nullable(),
});

const CreateChannelSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
});

const UpdateChannelSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
});

// List channels
const listChannelsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Channels"],
  summary: "List all channels for the current user",
  responses: {
    200: {
      description: "List of channels",
      content: {
        "application/json": {
          schema: z.object({
            channels: z.array(ChannelSchema),
          }),
        },
      },
    },
  },
});

app.openapi(listChannelsRoute, async (c) => {
  const user = c.get("user");

  const userChannels = await db
    .select({
      channel: channels,
    })
    .from(channelMembers)
    .innerJoin(channels, eq(channels.id, channelMembers.channelId))
    .where(
      and(
        eq(channelMembers.userId, user.id),
        isNull(channelMembers.deletedAt),
        isNull(channels.deletedAt)
      )
    );

  return c.json({
    channels: userChannels.map((r) => ({
      ...r.channel,
      createdAt: r.channel.createdAt.toISOString(),
      updatedAt: r.channel.updatedAt.toISOString(),
      deletedAt: r.channel.deletedAt?.toISOString() ?? null,
    })),
  });
});

// Discover all available channels (not joined)
const discoverChannelsRoute = createRoute({
  method: "get",
  path: "/discover",
  tags: ["Channels"],
  summary: "List all available channels to join",
  responses: {
    200: {
      description: "List of available channels",
      content: {
        "application/json": {
          schema: z.object({
            channels: z.array(
              ChannelSchema.extend({
                memberCount: z.number(),
                isMember: z.boolean(),
              })
            ),
          }),
        },
      },
    },
  },
});

app.openapi(discoverChannelsRoute, async (c) => {
  const user = c.get("user");

  // Get all non-deleted channels
  const allChannels = await db
    .select()
    .from(channels)
    .where(isNull(channels.deletedAt));

  // Get user's memberships
  const userMemberships = await db
    .select({ channelId: channelMembers.channelId })
    .from(channelMembers)
    .where(
      and(eq(channelMembers.userId, user.id), isNull(channelMembers.deletedAt))
    );

  const memberChannelIds = new Set(userMemberships.map((m) => m.channelId));

  // Get member counts for all channels
  const memberCounts = await db
    .select({
      channelId: channelMembers.channelId,
      count: count(),
    })
    .from(channelMembers)
    .where(isNull(channelMembers.deletedAt))
    .groupBy(channelMembers.channelId);

  const countMap = new Map(memberCounts.map((m) => [m.channelId, m.count]));

  return c.json({
    channels: allChannels.map((channel) => ({
      ...channel,
      createdAt: channel.createdAt.toISOString(),
      updatedAt: channel.updatedAt.toISOString(),
      deletedAt: channel.deletedAt?.toISOString() ?? null,
      memberCount: countMap.get(channel.id) ?? 0,
      isMember: memberChannelIds.has(channel.id),
    })),
  });
});

// Create channel
const createChannelRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Channels"],
  summary: "Create a new channel",
  request: {
    body: {
      content: {
        "application/json": {
          schema: CreateChannelSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Channel created",
      content: {
        "application/json": {
          schema: ChannelSchema,
        },
      },
    },
  },
});

app.openapi(createChannelRoute, async (c) => {
  const user = c.get("user");
  const body = c.req.valid("json");

  const channelId = nanoid();
  const now = new Date();

  const result = db.transaction((tx) => {
    // Каждая запись получает уникальную версию для корректной синхронизации
    const channelVer = incrementServerVersion(tx);

    const [channel] = tx
      .insert(channels)
      .values({
        id: channelId,
        name: body.name,
        description: body.description ?? null,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
        lastWriteServerVersion: channelVer,
      })
      .returning()
      .all();

    // Add creator as admin member (с отдельной версией)
    const memberVer = incrementServerVersion(tx);
    tx.insert(channelMembers)
      .values({
        id: nanoid(),
        channelId: channel.id,
        userId: user.id,
        role: "admin",
        joinedAt: now,
        lastWriteServerVersion: memberVer,
      })
      .run();

    return { channel, serverVer: memberVer };
  });

  return c.json(
    {
      ...result.channel,
      createdAt: result.channel.createdAt.toISOString(),
      updatedAt: result.channel.updatedAt.toISOString(),
      deletedAt: result.channel.deletedAt?.toISOString() ?? null,
    },
    201
  );
});

// Get channel
const getChannelRoute = createRoute({
  method: "get",
  path: "/:id",
  tags: ["Channels"],
  summary: "Get a channel by ID",
  request: {
    params: z.object({
      id: z.string(),
    }),
  },
  responses: {
    200: {
      description: "Channel details",
      content: {
        "application/json": {
          schema: ChannelSchema,
        },
      },
    },
    404: {
      description: "Channel not found",
    },
  },
});

app.openapi(getChannelRoute, async (c) => {
  const { id } = c.req.valid("param");

  const channel = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, id), isNull(channels.deletedAt)))
    .get();

  if (!channel) {
    return c.json({ error: "Channel not found" }, 404);
  }

  return c.json({
    ...channel,
    createdAt: channel.createdAt.toISOString(),
    updatedAt: channel.updatedAt.toISOString(),
    deletedAt: channel.deletedAt?.toISOString() ?? null,
  });
});

// Update channel
const updateChannelRoute = createRoute({
  method: "patch",
  path: "/:id",
  tags: ["Channels"],
  summary: "Update a channel",
  request: {
    params: z.object({
      id: z.string(),
    }),
    body: {
      content: {
        "application/json": {
          schema: UpdateChannelSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Channel updated",
      content: {
        "application/json": {
          schema: ChannelSchema,
        },
      },
    },
    404: {
      description: "Channel not found",
    },
  },
});

app.openapi(updateChannelRoute, async (c) => {
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  const result = db.transaction((tx) => {
    const serverVer = incrementServerVersion(tx);

    const [channel] = tx
      .update(channels)
      .set({
        ...body,
        updatedAt: new Date(),
        lastWriteServerVersion: serverVer,
      })
      .where(and(eq(channels.id, id), isNull(channels.deletedAt)))
      .returning()
      .all();

    return { channel, serverVer };
  });

  if (!result.channel) {
    return c.json({ error: "Channel not found" }, 404);
  }

  return c.json({
    ...result.channel,
    createdAt: result.channel.createdAt.toISOString(),
    updatedAt: result.channel.updatedAt.toISOString(),
    deletedAt: result.channel.deletedAt?.toISOString() ?? null,
  });
});

// Delete channel (soft delete)
const deleteChannelRoute = createRoute({
  method: "delete",
  path: "/:id",
  tags: ["Channels"],
  summary: "Delete a channel",
  request: {
    params: z.object({
      id: z.string(),
    }),
  },
  responses: {
    200: {
      description: "Channel deleted",
    },
    404: {
      description: "Channel not found",
    },
  },
});

app.openapi(deleteChannelRoute, async (c) => {
  const { id } = c.req.valid("param");

  const result = db.transaction((tx) => {
    const now = new Date();

    // Каждая группа записей получает уникальную версию
    const channelVer = incrementServerVersion(tx);
    const [channel] = tx
      .update(channels)
      .set({
        deletedAt: now,
        updatedAt: now,
        lastWriteServerVersion: channelVer,
      })
      .where(and(eq(channels.id, id), isNull(channels.deletedAt)))
      .returning()
      .all();

    if (!channel) {
      return { channel: null, serverVer: channelVer };
    }

    // Cascade: update all messages in this channel with new version
    const messagesVer = incrementServerVersion(tx);
    tx.update(messages)
      .set({
        deletedAt: now,
        updatedAt: now,
        lastWriteServerVersion: messagesVer,
      })
      .where(and(eq(messages.channelId, id), isNull(messages.deletedAt)))
      .run();

    // Cascade: update all channel members in this channel with new version
    const membersVer = incrementServerVersion(tx);
    tx.update(channelMembers)
      .set({
        deletedAt: now,
        lastWriteServerVersion: membersVer,
      })
      .where(
        and(eq(channelMembers.channelId, id), isNull(channelMembers.deletedAt))
      )
      .run();

    return { channel, serverVer: membersVer };
  });

  if (!result.channel) {
    return c.json({ error: "Channel not found" }, 404);
  }

  return c.json({ success: true });
});

// Join channel
const joinChannelRoute = createRoute({
  method: "post",
  path: "/:id/join",
  tags: ["Channels"],
  summary: "Join a channel",
  request: {
    params: z.object({
      id: z.string(),
    }),
  },
  responses: {
    200: {
      description: "Joined channel",
    },
    404: {
      description: "Channel not found",
    },
  },
});

app.openapi(joinChannelRoute, async (c) => {
  const user = c.get("user");
  const { id } = c.req.valid("param");

  const channel = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, id), isNull(channels.deletedAt)))
    .get();

  if (!channel) {
    return c.json({ error: "Channel not found" }, 404);
  }

  const existing = await db
    .select()
    .from(channelMembers)
    .where(
      and(
        eq(channelMembers.channelId, id),
        eq(channelMembers.userId, user.id),
        isNull(channelMembers.deletedAt)
      )
    )
    .get();

  if (existing) {
    return c.json({ success: true, message: "Already a member" });
  }

  const result = db.transaction((tx) => {
    const serverVer = incrementServerVersion(tx);

    tx.insert(channelMembers)
      .values({
        id: nanoid(),
        channelId: id,
        userId: user.id,
        role: "member",
        joinedAt: new Date(),
        lastWriteServerVersion: serverVer,
      })
      .run();

    return { serverVer };
  });

  return c.json(result);
});

// Get channel members
const getChannelMembersRoute = createRoute({
  method: "get",
  path: "/:id/members",
  tags: ["Channels"],
  summary: "Get channel members",
  request: {
    params: z.object({
      id: z.string(),
    }),
  },
  responses: {
    200: {
      description: "List of members",
      content: {
        "application/json": {
          schema: z.object({
            members: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                email: z.string(),
                role: z.string(),
                joinedAt: z.string(),
              })
            ),
          }),
        },
      },
    },
  },
});

app.openapi(getChannelMembersRoute, async (c) => {
  const { id } = c.req.valid("param");

  const members = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: channelMembers.role,
      joinedAt: channelMembers.joinedAt,
    })
    .from(channelMembers)
    .innerJoin(users, eq(users.id, channelMembers.userId))
    .where(
      and(eq(channelMembers.channelId, id), isNull(channelMembers.deletedAt))
    );

  return c.json({
    members: members.map((m) => ({
      ...m,
      joinedAt: m.joinedAt.toISOString(),
    })),
  });
});

export default app;
