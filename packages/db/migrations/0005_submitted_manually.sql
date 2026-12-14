CREATE TABLE applications_new (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
  status TEXT NOT NULL CHECK(status IN ('discovered','filtered_out','scored','below_threshold','drafting','draft_failed','pending_approval','approved','discarded','snoozed','sending','sent','action_failed','submitted_manually')),
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  updated_at TEXT NOT NULL,
  score REAL CHECK(score IS NULL OR (score >= 0 AND score <= 1)),
  assessment TEXT CHECK(assessment IS NULL OR json_valid(assessment))
);
--> statement-breakpoint
INSERT INTO applications_new (id, job_id, status, version, updated_at, score, assessment)
SELECT id, job_id, status, version, updated_at, score, assessment FROM applications;
--> statement-breakpoint
CREATE TABLE events_new (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id),
  from_status TEXT CHECK(from_status IN ('discovered','filtered_out','scored','below_threshold','drafting','draft_failed','pending_approval','approved','discarded','snoozed','sending','sent','action_failed','submitted_manually')),
  to_status TEXT NOT NULL CHECK(to_status IN ('discovered','filtered_out','scored','below_threshold','drafting','draft_failed','pending_approval','approved','discarded','snoozed','sending','sent','action_failed','submitted_manually')),
  actor TEXT NOT NULL,
  at TEXT NOT NULL,
  detail TEXT
);
--> statement-breakpoint
INSERT INTO events_new (id, application_id, from_status, to_status, actor, at, detail)
SELECT id, application_id, from_status, to_status, actor, at, detail FROM events;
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
