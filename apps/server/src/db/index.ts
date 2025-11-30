import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { serverVersion } from "./schema";
import { eq, sql } from "drizzle-orm";

const sqlite = new Database("./data/app.db");
export const db = drizzle(sqlite, { schema });

// Initialize server version if not exists
export function initializeServerVersion() {
  const existing = db
    .select()
    .from(serverVersion)
    .where(eq(serverVersion.id, 1))
    .get();
  if (!existing) {
    db.insert(serverVersion).values({ id: 1, version: 0 }).run();
  }
}

// Get current server version
export function getCurrentServerVersion(): number {
  const result = db
    .select()
    .from(serverVersion)
    .where(eq(serverVersion.id, 1))
    .get();
  return result?.version ?? 0;
}

// Increment and get new server version
// Must be called within a transaction
export function incrementServerVersion(tx: any): number {
  const result = tx
    .update(serverVersion)
    .set({ version: sql`version + 1` })
    .where(eq(serverVersion.id, 1))
    .returning({ version: serverVersion.version })
    .get();
  return result?.version ?? 0;
}

export { schema };
