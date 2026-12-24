import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);

/** SQL of the project's migrations, in order, from `from` (included) to `until` (excluded): "0004"… */
export function migrationsSql(from = "", until = "~"): string {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql") && f >= from && f < until)
    .sort()
    .map((f) => readFileSync(new URL(f, MIGRATIONS), "utf8"))
    .join("\n");
}

/**
 * Minimal D1 stand-in over node:sqlite (same SQLite engine), with the project's migrations applied.
 * `until` stops before that migration, to fill the database in its older format.
 */
export function createTestDb(until?: string): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(migrationsSql("", until));

  const statement = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...v: unknown[]) => statement(sql, v as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[], success: true, meta: {} }),
    run: async () => {
      const r = sqlite.prepare(sql).run(...values);
      return {
        success: true,
        results: [],
        meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) },
      };
    },
  });

  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (stmts: { run: () => Promise<unknown> }[]) => {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
    exec: async (sql: string) => {
      sqlite.exec(sql);
      return { count: 0, duration: 0 };
    },
  };
  return db as unknown as D1Database;
}

export const MAISON_HOURS = {
  0: [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "22:00" },
  ],
  1: [{ open: "19:00", close: "22:30" }],
  2: [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "23:00" },
  ],
  3: [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "23:00" },
  ],
  4: [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "23:00" },
  ],
  5: [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "23:00" },
  ],
  6: [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "23:00" },
  ],
};

export async function insertRestaurant(db: D1Database, slug: string, capacity = 80): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO restaurants (slug, name, website, capacity, hours, reservation_email)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(
      slug,
      slug,
      `https://${slug}.example`,
      capacity,
      JSON.stringify(MAISON_HOURS),
      `${slug}@example.com`,
    )
    .first<{ id: number }>();
  if (!row) throw new Error("insert failed");
  return row.id;
}
