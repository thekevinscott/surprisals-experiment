-- Cover graph success/completion classification without loading test stdout/stderr.
CREATE INDEX IF NOT EXISTS graph_test_passed ON test_results(t_id, passed);
-- Retry exhaustion needs only timeout attempts, grouped by their sample.
CREATE INDEX IF NOT EXISTS graph_timed_out ON t_attempts(turn_id, sample) WHERE timed_out;
