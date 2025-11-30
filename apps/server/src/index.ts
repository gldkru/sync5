import { serve } from "@hono/node-server";
import { OpenAPIHono } from "@hono/zod-openapi";
import { swaggerUI } from "@hono/swagger-ui";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { createServer } from "http";
import { auth } from "./lib/auth";
import { db, initializeServerVersion } from "./db";
import { setupWebSocketServer } from "./lib/websocket";
import channelsRouter from "./routes/channels";
import messagesRouter from "./routes/messages";
import syncRouter from "./routes/sync";
import type { Session } from "./lib/auth";
// Auth middleware for protected routes
import { Context } from "hono";

// Initialize database
initializeServerVersion();

type Variables = {
  user: Session["user"];
  session: Session["session"];
};

const app = new OpenAPIHono<{ Variables: Variables }>();

// Middleware
app.use(
  "*",
  cors({
    origin: ["http://localhost:4001", "http://localhost:4173"],
    credentials: true,
  })
);
app.use("*", logger());

// Better-auth handler
app.all("/api/auth/*", (c) => {
  return auth.handler(c.req.raw);
});

// Auth middleware for protected routes
const authMiddleware = async (
  c: Context<{ Variables: Variables }>,
  next: () => Promise<void>
) => {
  const session = await auth.api.getSession({
    headers: c.req.raw.headers,
  });

  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  c.set("user", session.user);
  c.set("session", session.session);
  await next();
};

// Apply auth middleware to protected routes
app.use("/api/channels/*", authMiddleware);
app.use("/api/sync/*", authMiddleware);

// Mount routes
app.route("/api/channels", channelsRouter);
app.route("/api/channels", messagesRouter);
app.route("/api/sync", syncRouter);

// OpenAPI documentation
app.doc("/api/openapi.json", {
  openapi: "3.0.0",
  info: {
    title: "Sync5 Chat API",
    version: "1.0.0",
    description: "Multi-user chat API with sync engine",
  },
  servers: [
    {
      url: "http://localhost:4000",
      description: "Development server",
    },
  ],
});

// Swagger UI
app.get("/api/docs", swaggerUI({ url: "/api/openapi.json" }));

// Health check
app.get("/api/health", (c) => {
  return c.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Create HTTP server for both Hono and WebSocket
const httpServer = createServer((req, res) => {
  // Handle HTTP requests through Hono
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const request = new Request(url.toString(), {
    method: req.method,
    headers: req.headers as HeadersInit,
    // @ts-ignore
    body: req.method !== "GET" && req.method !== "HEAD" ? req : undefined,
    // @ts-ignore - Node.js specific
    duplex: "half",
  });

  Promise.resolve(app.fetch(request))
    .then(async (response) => {
      res.statusCode = response.status;
      response.headers.forEach((value: string, key: string) => {
        res.setHeader(key, value);
      });
      const body = await response.arrayBuffer();
      res.end(Buffer.from(body));
    })
    .catch((err: unknown) => {
      console.error("Request error:", err);
      res.statusCode = 500;
      res.end("Internal Server Error");
    });
});

// Setup WebSocket server
setupWebSocketServer(httpServer);

const PORT = parseInt(process.env.PORT || "4000");

httpServer.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
  console.log(`📚 API docs at http://localhost:${PORT}/api/docs`);
  console.log(`🔌 WebSocket at ws://localhost:${PORT}`);
});

export default app;
