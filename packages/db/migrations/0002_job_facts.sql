ALTER TABLE jobs ADD COLUMN facts TEXT CHECK(facts IS NULL OR json_valid(facts));
