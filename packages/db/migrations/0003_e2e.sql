CREATE TABLE applications_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
  status TEXT NOT NULL CHECK(status IN ('discovered','filtered_out','scored','below_threshold','drafting','draft_failed','pending_approval','approved','discarded','snoozed','sending','sent','action_failed')),
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  updated_at TEXT NOT NULL,
  score REAL CHECK(score IS NULL OR (score >= 0 AND score <= 1)),
  assessment TEXT CHECK(assessment IS NULL OR json_valid(assessment))
);
--> statement-breakpoint
INSERT INTO applications_new (id, job_id, status, version, updated_at)
SELECT id, job_id, status, version, updated_at FROM applications;
--> statement-breakpoint
CREATE TABLE events_new (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  from_status TEXT CHECK(from_status IN ('discovered','filtered_out','scored','below_threshold','drafting','draft_failed','pending_approval','approved','discarded','snoozed','sending','sent','action_failed')),
  to_status TEXT NOT NULL CHECK(to_status IN ('discovered','filtered_out','scored','below_threshold','drafting','draft_failed','pending_approval','approved','discarded','snoozed','sending','sent','action_failed')),
  actor TEXT NOT NULL,
  at TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO events_new SELECT id, application_id, from_status, to_status, actor, at FROM events;
--> statement-breakpoint
DROP TABLE events;
--> statement-breakpoint
DROP TABLE applications;
--> statement-breakpoint
ALTER TABLE applications_new RENAME TO applications;
--> statement-breakpoint
ALTER TABLE events_new RENAME TO events;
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
CREATE TABLE artifacts (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  kind TEXT NOT NULL CHECK(kind IN ('cv_pdf','cv_json','email')),
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,
  generator TEXT NOT NULL CHECK(json_valid(generator)),
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE approvals (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  artifact_set_hash TEXT NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','expired','superseded')),
  expires_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE actions (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  approval_id TEXT NOT NULL REFERENCES approvals(id),
  kind TEXT NOT NULL CHECK(kind = 'send_email'),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('queued','done','failed')),
  destination TEXT NOT NULL,
  dry_run INTEGER NOT NULL CHECK(dry_run IN (0,1)),
  external_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  done_at TEXT
);
--> statement-breakpoint
CREATE TABLE heartbeats (
  component TEXT PRIMARY KEY NOT NULL,
  at TEXT NOT NULL,
  info TEXT CHECK(info IS NULL OR json_valid(info))
);
