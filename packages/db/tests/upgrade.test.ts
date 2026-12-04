import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import SQLite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { applications, events, jobs, openDatabase } from "../src/index.ts";

it("upgrades a database that only has migration 0001 and keeps its rows", () => {
  const directory = mkdtempSync(join(tmpdir(), "careerops-upgrade-"));
  const filename = join(directory, "state.sqlite");
  try {
    const [first] = readMigrationFiles({
      migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
    });
    if (!first) throw new Error("missing migration 0001");
    const legacy = new SQLite(filename);
    legacy.exec(
      "CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at INTEGER NOT NULL UNIQUE)",
    );
    for (const statement of first.sql) legacy.exec(statement);
    legacy
      .prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)")
      .run(first.hash, first.folderMillis);
    legacy.exec(
      "INSERT INTO jobs (id, source_id, external_id, company, title, url, description) VALUES ('j1','s','1','Example','Engineer','https://example.com/1','Build.')",
    );
    legacy.exec(
      "INSERT INTO applications (id, job_id, status, version, updated_at) VALUES ('a1','j1','scored',1,'2026-12-03T12:00:00.000Z')",
    );
    legacy.exec(
      "INSERT INTO events (id, application_id, from_status, to_status, actor, at) VALUES ('a1:1','a1','discovered','scored','x','2026-12-03T12:00:00.000Z')",
    );
    legacy.close();

    const db = openDatabase(filename);
    try {
      expect(db.select().from(jobs).get()).toMatchObject({ id: "j1", facts: null });
      const applied = () =>
        db.$client.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get();
      expect(db.select().from(applications).get()).toMatchObject({
        id: "a1",
        status: "scored",
        score: null,
      });
      expect(db.select().from(events).all()).toHaveLength(1);
      expect(applied()).toEqual({ n: 4 });
      db.update(jobs)
        .set({ facts: { seniority: "senior" } })
        .run();
      expect(db.select().from(jobs).get()?.facts).toEqual({ seniority: "senior" });
    } finally {
      db.$client.close();
    }
    const reopened = openDatabase(filename);
    try {
      expect(
        reopened.$client.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get(),
      ).toEqual({
        n: 4,
      });
    } finally {
      reopened.$client.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
