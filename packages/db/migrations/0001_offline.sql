CREATE TABLE jobs (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX jobs_source_identity ON jobs(source_id, external_id);
--> statement-breakpoint
CREATE TABLE applications (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
  status TEXT NOT NULL CHECK(status IN ('discovered','filtered_out','scored','below_threshold','drafting')),
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE events (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  from_status TEXT CHECK(from_status IN ('discovered','filtered_out','scored','below_threshold','drafting')),
  to_status TEXT NOT NULL CHECK(to_status IN ('discovered','filtered_out','scored','below_threshold','drafting')),
  actor TEXT NOT NULL,
  at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
--> statement-breakpoint
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
--> statement-breakpoint
CREATE TRIGGER events_no_replace BEFORE INSERT ON events
WHEN EXISTS (SELECT 1 FROM events WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
--> statement-breakpoint
CREATE TABLE tasks (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK(type = 'assess_fit'),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  dedupe_key TEXT NOT NULL UNIQUE,
  run_after TEXT NOT NULL,
  lease_until TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0)
);
--> statement-breakpoint
CREATE INDEX tasks_ready_idx ON tasks(run_after, lease_until);
