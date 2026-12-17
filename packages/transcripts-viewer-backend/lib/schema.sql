CREATE TABLE runs (
  id TEXT PRIMARY KEY, -- 'runs/<run>'
  command TEXT,
  created TEXT,
  ended TEXT,
  exit_code INTEGER,
  error TEXT,
  ended_by TEXT,
  signal INTEGER,
  git TEXT, -- JSON object
  labnotes_version TEXT,
  labnotes_command TEXT,
  pid INTEGER,
  pid_created REAL
);

CREATE TABLE params (
  run_id TEXT PRIMARY KEY NOT NULL REFERENCES runs(id),
  "cap-strategy" TEXT,
  "problem-dir" TEXT,
  problem_id TEXT GENERATED ALWAYS AS (
    json_extract('[' || replace(json_quote("problem-dir"), '/', '","') || ']', '$[#-1]')
  ) STORED
);

CREATE TABLE invocations (
  run_id TEXT NOT NULL REFERENCES runs(id),
  position INTEGER NOT NULL, -- zero-based index in run.json's invocations array
  started TEXT,
  ended TEXT,
  exit_code INTEGER,
  ended_by TEXT,
  error TEXT,
  git TEXT,
  dirty INTEGER,
  patch TEXT,
  args TEXT, -- JSON array
  labnotes_version TEXT,
  labnotes_command TEXT,
  stdout TEXT,
  stderr TEXT,
  PRIMARY KEY (run_id, position)
);

CREATE TABLE settings (
  run_id TEXT PRIMARY KEY NOT NULL REFERENCES runs(id),
  problem_dir TEXT,
  output TEXT,
  u_model TEXT,
  u_thinking TEXT,
  u_provider TEXT,
  t_model TEXT,
  t_provider TEXT,
  cap_strategy TEXT,
  scorer_base_url TEXT,
  scorer_model TEXT,
  t_samples INTEGER,
  t_pool_size INTEGER,
  t_sample_timeout REAL,
  t_sample_retries INTEGER,
  infra_retries INTEGER,
  window_forks INTEGER,
  fork_turns INTEGER,
  window_solo_turns INTEGER,
  max_u_turns INTEGER,
  git_commit TEXT
);

CREATE TABLE advices (
  id TEXT PRIMARY KEY, -- 'runs/<run>/advices/<hash>'
  content TEXT NOT NULL,
  score REAL,
  tokens JSON
);

CREATE TABLE windows (
  id TEXT PRIMARY KEY, -- 'runs/<run>/windows/<window>'
  run_id TEXT NOT NULL REFERENCES runs(id),
  position INTEGER NOT NULL,
  UNIQUE (run_id, position)
);

CREATE TABLE forks (
  id        TEXT PRIMARY KEY,           -- 'runs/<run>/windows/W/forks/F'
  window_id TEXT NOT NULL REFERENCES windows(id),
  transcript_id TEXT UNIQUE REFERENCES transcripts(id),
  position  INTEGER NOT NULL,           -- F
  UNIQUE (window_id, position)
);

CREATE TABLE turns (
  id       TEXT PRIMARY KEY,            -- 'runs/<run>/windows/W/forks/F/turns/N'
  fork_id  TEXT NOT NULL REFERENCES forks(id),
  transcript_position INTEGER, -- metadata.json u_messages: assistant reply row
  position INTEGER NOT NULL,            -- N
  UNIQUE (fork_id, position)
);

CREATE TABLE turn_advice (
  turn_id   TEXT NOT NULL UNIQUE REFERENCES turns(id),
  advice_id TEXT NOT NULL REFERENCES advices(id)
);

CREATE TABLE ts (
  id        TEXT PRIMARY KEY,           -- 'runs/<run>/windows/W/forks/F/turns/N/ts/S'
  turn_id   TEXT NOT NULL REFERENCES turns(id),
  position  INTEGER NOT NULL,           -- S
  passed    INTEGER,                    -- all tests: 1; any failure: 0; no results: NULL
  UNIQUE (turn_id, position)
);

CREATE TABLE t_attempts (
  id        TEXT PRIMARY KEY,           -- 'runs/<run>/windows/W/forks/F/turns/N/ts/S/attempts/A'
  turn_id   TEXT NOT NULL REFERENCES turns(id),
  sample    INTEGER NOT NULL,           -- S
  position  INTEGER NOT NULL,           -- A
  exit_code INTEGER,                    -- NULL when timed out
  timed_out INTEGER NOT NULL,
  UNIQUE (turn_id, sample, position)
);

CREATE TABLE files (
  id         TEXT PRIMARY KEY,          -- 'runs/<run>/windows/W/forks/F/turns/N/ts/S/attempts/A/src/<path>'
  attempt_id TEXT NOT NULL REFERENCES t_attempts(id),
  path       TEXT NOT NULL,             -- relative to the attempt's src/
  content    TEXT NOT NULL,
  UNIQUE (attempt_id, path)
);

CREATE TABLE test_results (
  id     TEXT PRIMARY KEY,              -- 'runs/<run>/windows/W/forks/F/turns/N/ts/S/attempts/A/tests.json#<test>'
  t_id   TEXT NOT NULL REFERENCES ts(id),
  test   INTEGER NOT NULL,              -- test case number in the suite
  stdout TEXT NOT NULL,
  stderr TEXT NOT NULL,
  passed INTEGER NOT NULL,
  status TEXT NOT NULL,
  UNIQUE (t_id, test)
);

CREATE TABLE problems (
  id TEXT PRIMARY KEY ON CONFLICT IGNORE,
  "question.txt" TEXT,
  "input_output.json" TEXT,
  "solutions.json" TEXT,
  summary TEXT,
  solution_summary TEXT
);

CREATE TABLE transcripts (
  id TEXT PRIMARY KEY -- filepath relative to the experiment directory
);

CREATE TABLE transcript_rows (
  transcript_id TEXT NOT NULL REFERENCES transcripts(id),
  position INTEGER NOT NULL, -- zero-based newline position
  content JSON NOT NULL,
  PRIMARY KEY (transcript_id, position)
);
