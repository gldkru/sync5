import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { db, incrementServerVersion } from "../db";
import { messages, channelMembers, users } from "../db/schema";
import { eq, and, isNull, desc } from "drizzle-orm";
import { nanoid } from "../lib/utils";
import type { Session } from "../lib/auth";
import { broadcast } from "../lib/websocket";

type Variables = {
  user: Session["user"];
  session: Session["session"];
};

const app = new OpenAPIHono<{ Variables: Variables }>();

// Schema definitions
const MessageSchema = z.object({
  id: z.string(),
  channelId: z.string(),
  userId: z.string(),
  content: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastWriteServerVersion: z.number(),
  deletedAt: z.string().nullable(),
  user: z
    .object({
      id: z.string(),
      name: z.string(),
    })
    .optional(),
});

const CreateMessageSchema = z.object({
  content: z.string().min(1).max(4000),
});

const UpdateMessageSchema = z.object({
  content: z.string().min(1).max(4000),
});

// List messages in channel
const listMessagesRoute = createRoute({
  method: "get",
  path: "/:channelId/messages",
  tags: ["Messages"],
  summary: "List messages in a channel",
  request: {
    params: z.object({
      channelId: z.string(),
    }),
    query: z.object({
      limit: z.string().optional().default("50"),
      offset: z.string().optional().default("0"),
    }),
  },
  responses: {
    200: {
      description: "List of messages",
      content: {
        "application/json": {
          schema: z.object({
            messages: z.array(MessageSchema),
          }),
        },
      },
    },
    403: {
      description: "Not a member of this channel",
    },
  },
});

app.openapi(listMessagesRoute, async (c) => {
  const user = c.get("user");
  const { channelId } = c.req.valid("param");
  const { limit, offset } = c.req.valid("query");

  // Check if user is a member
  const membership = await db
    .select()
    .from(channelMembers)
    .where(
      and(
        eq(channelMembers.channelId, channelId),
        eq(channelMembers.userId, user.id),
        isNull(channelMembers.deletedAt)
      )
    )
    .get();

  if (!membership) {
    return c.json({ error: "Not a member of this channel" }, 403);
  }

  const channelMessages = await db
    .select({
      message: messages,
      user: {
        id: users.id,
        name: users.name,
      },
    })
    .from(messages)
    .innerJoin(users, eq(users.id, messages.userId))
    .where(and(eq(messages.channelId, channelId), isNull(messages.deletedAt)))
    .orderBy(desc(messages.createdAt))
    .limit(parseInt(limit))
    .offset(parseInt(offset));

  return c.json({
    messages: channelMessages.map((r) => ({
      ...r.message,
      createdAt: r.message.createdAt.toISOString(),
      updatedAt: r.message.updatedAt.toISOString(),
      deletedAt: r.message.deletedAt?.toISOString() ?? null,
      user: r.user,
    })),
  });
});

// Create message
const createMessageRoute = createRoute({
  method: "post",
  path: "/:channelId/messages",
  tags: ["Messages"],
  summary: "Create a new message",
  request: {
    params: z.object({
      channelId: z.string(),
    }),
    body: {
      content: {
        "application/json": {
          schema: CreateMessageSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Message created",
      content: {
        "application/json": {
          schema: MessageSchema,
        },
      },
    },
    403: {
      description: "Not a member of this channel",
    },
  },
});

app.openapi(createMessageRoute, async (c) => {
  try {
    const user = c.get("user");
    const { channelId } = c.req.valid("param");
    const body = c.req.valid("json");

    // Check if user is a member
    const membership = await db
      .select()
      .from(channelMembers)
      .where(
        and(
          eq(channelMembers.channelId, channelId),
          eq(channelMembers.userId, user.id),
          isNull(channelMembers.deletedAt)
        )
      )
      .get();

    if (!membership) {
      return c.json({ error: "Not a member of this channel" }, 403);
    }

    const result = db.transaction((tx) => {
      const serverVer = incrementServerVersion(tx);
      const messageId = nanoid();
      const now = new Date();

      const [message] = tx
        .insert(messages)
        .values({
          id: messageId,
          channelId,
          userId: user.id,
          content: body.content,
          createdAt: now,
          updatedAt: now,
          lastWriteServerVersion: serverVer,
        })
        .returning()
        .all();

      return { message, serverVer };
    });

    const response = {
      ...result.message,
      createdAt: result.message.createdAt.toISOString(),
      updatedAt: result.message.updatedAt.toISOString(),
      deletedAt: result.message.deletedAt?.toISOString() ?? null,
      user: {
        id: user.id,
        name: user.name,
      },
    };

    // Broadcast to WebSocket clients (exclude creator)
    broadcast(
      {
        type: "new_message",
        channelId,
        serverVersion: result.serverVer,
        data: response,
      },
      user.id
    );

    return c.json(response, 201);
  } catch (error) {
    console.error("Create message error:", error);
    throw error;
  }
});

// Update message
const updateMessageRoute = createRoute({
  method: "patch",
  path: "/:channelId/messages/:messageId",
  tags: ["Messages"],
  summary: "Update a message",
  request: {
    params: z.object({
      channelId: z.string(),
      messageId: z.string(),
    }),
    body: {
      content: {
        "application/json": {
          schema: UpdateMessageSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Message updated",
      content: {
        "application/json": {
          schema: MessageSchema,
        },
      },
    },
    403: {
      description: "Not allowed to edit this message",
    },
    404: {
      description: "Message not found",
    },
  },
});

app.openapi(updateMessageRoute, async (c) => {
  const user = c.get("user");
  const { messageId } = c.req.valid("param");
  const body = c.req.valid("json");

  // Check if user owns the message
  const existingMessage = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)))
    .get();

  if (!existingMessage) {
    return c.json({ error: "Message not found" }, 404);
  }

  if (existingMessage.userId !== user.id) {
    return c.json({ error: "Not allowed to edit this message" }, 403);
  }

  const result = db.transaction((tx) => {
    const serverVer = incrementServerVersion(tx);

    const [message] = tx
      .update(messages)
      .set({
        content: body.content,
        updatedAt: new Date(),
        lastWriteServerVersion: serverVer,
      })
      .where(eq(messages.id, messageId))
      .returning()
      .all();

    return { message, serverVer };
  });

  const response = {
    ...result.message,
    createdAt: result.message.createdAt.toISOString(),
    updatedAt: result.message.updatedAt.toISOString(),
    deletedAt: result.message.deletedAt?.toISOString() ?? null,
  };

  // Broadcast update (exclude creator)
  broadcast(
    {
      type: "message_updated",
      channelId: result.message.channelId,
      serverVersion: result.serverVer,
      data: response,
    },
    user.id
  );

  return c.json(response);
});

// Delete message (soft delete)
const deleteMessageRoute = createRoute({
  method: "delete",
  path: "/:channelId/messages/:messageId",
  tags: ["Messages"],
  summary: "Delete a message",
  request: {
    params: z.object({
      channelId: z.string(),
      messageId: z.string(),
    }),
  },
  responses: {
    200: {
      description: "Message deleted",
    },
    403: {
      description: "Not allowed to delete this message",
    },
    404: {
      description: "Message not found",
    },
  },
});

app.openapi(deleteMessageRoute, async (c) => {
  const user = c.get("user");
  const { messageId, channelId } = c.req.valid("param");

  // Check if user owns the message or is admin
  const existingMessage = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)))
    .get();

  if (!existingMessage) {
    return c.json({ error: "Message not found" }, 404);
  }

  const membership = await db
    .select()
    .from(channelMembers)
    .where(
      and(
        eq(channelMembers.channelId, existingMessage.channelId),
        eq(channelMembers.userId, user.id),
        isNull(channelMembers.deletedAt)
      )
    )
    .get();

  if (existingMessage.userId !== user.id && membership?.role !== "admin") {
    return c.json({ error: "Not allowed to delete this message" }, 403);
  }

  const result = db.transaction((tx) => {
    const serverVer = incrementServerVersion(tx);
    const now = new Date();

    tx.update(messages)
      .set({
        deletedAt: now,
        updatedAt: now,
        lastWriteServerVersion: serverVer,
      })
      .where(eq(messages.id, messageId))
      .run();

    return { serverVer };
  });

  // Broadcast deletion (exclude creator)
  broadcast(
    {
      type: "message_deleted",
      channelId,
      serverVersion: result.serverVer,
      data: { id: messageId },
    },
    user.id
  );

  return c.json({ success: true });
});

export default app;
