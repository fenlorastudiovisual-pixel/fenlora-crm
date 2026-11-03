import { and, eq, isNull } from "drizzle-orm";
import { apiTokens } from "../db/schema";
import type { Database } from "./db";
import type { TokenRecord } from "./auth";

export async function findActiveToken(db: Database, hash: string): Promise<TokenRecord | null> {
  const rows = await db
    .select({ id: apiTokens.id, name: apiTokens.name, kind: apiTokens.kind, scopes: apiTokens.scopes })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hash), isNull(apiTokens.revokedAt)))
    .limit(1);
  const row = rows[0];
  return row ? { ...row, scopes: row.scopes ?? [] } : null;
}

export function touchToken(db: Database, id: string): Promise<unknown> {
  return db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, id));
}
