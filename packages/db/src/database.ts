import { fileURLToPath } from "node:url";
import SQLite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import * as schema from "./schema.ts";

/** `readonly` opens an existing, already-migrated file without writing (no WAL switch, no migrations). */
export function openDatabase(filename: string, options: { readonly?: boolean } = {}) {
  const readonly = options.readonly === true;
  const sqlite = new SQLite(filename, { readonly, fileMustExist: readonly });
  try {
    if (readonly) {
      sqlite.pragma("busy_timeout = 5000");
      return drizzle(sqlite, { schema });
    }
    sqlite.pragma("busy_timeout = 5000");
    // Switching a fresh file to WAL can return SQLITE_BUSY without consulting busy_timeout
    // (lock-upgrade deadlock avoidance) while another connection opens it; retry within the same budget.
    const deadline = Date.now() + 5000;
    for (;;) {
      try {
        sqlite.pragma("journal_mode = WAL");
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "SQLITE_BUSY" || Date.now() > deadline)
          throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    // Off while migrating so a migration may rebuild a parent table (SQLite's documented procedure);
    // the pragma is a no-op inside a transaction, hence set here and checked before commit below.
    sqlite.pragma("foreign_keys = OFF");
    const db = drizzle(sqlite, { schema });
    const migrations = readMigrationFiles({
      migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
    });
    // Read the journal only after acquiring the write lock; Drizzle's sync migrator reads before BEGIN.
    sqlite
      .transaction(() => {
        sqlite.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations (
        id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at INTEGER NOT NULL UNIQUE
      )`);
        const applied = sqlite
          .prepare<[], { hash: string; created_at: number }>(
            "SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at",
          )
          .all();
        for (const migration of migrations) {
          const existing = applied.find((entry) => entry.created_at === migration.folderMillis);
          if (existing) {
            if (existing.hash !== migration.hash)
              throw new Error("Applied migration checksum differs");
            continue;
          }
          for (const statement of migration.sql) sqlite.exec(statement);
          sqlite
            .prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)")
            .run(migration.hash, migration.folderMillis);
        }
        if ((sqlite.pragma("foreign_key_check") as unknown[]).length > 0)
          throw new Error("Migration left foreign key violations");
      })
      .immediate();
    sqlite.pragma("foreign_keys = ON");
    return db;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

export type CareerDatabase = ReturnType<typeof openDatabase>;
