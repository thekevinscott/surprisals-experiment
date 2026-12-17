CREATE TABLE screen_cells (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  effort TEXT NOT NULL
);

CREATE TABLE screen_results (
  cell_id TEXT PRIMARY KEY REFERENCES screen_cells(id),
  advice_id TEXT REFERENCES advices(id), -- NULL for the original question
  effort TEXT NOT NULL,
  all_passed JSON NOT NULL,
  passed INTEGER NOT NULL
);

CREATE TABLE screen_files (
  id TEXT PRIMARY KEY,
  advice_id TEXT NOT NULL REFERENCES advices(id),
  effort TEXT NOT NULL,
  sample INTEGER NOT NULL,
  attempt INTEGER NOT NULL,
  kind TEXT NOT NULL,
  content TEXT
);
CREATE INDEX IF NOT EXISTS screen_files_sample ON screen_files(advice_id, effort, sample, attempt);
