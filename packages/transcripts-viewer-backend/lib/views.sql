DROP VIEW IF EXISTS advice_improvements;
DROP VIEW IF EXISTS best_advice_per_problem;
DROP VIEW IF EXISTS run_turn_counts;
DROP VIEW IF EXISTS fork_phase_summary;
DROP VIEW IF EXISTS window_summary;
DROP VIEW IF EXISTS fork_summary;
DROP VIEW IF EXISTS fork_best_advice;
DROP VIEW IF EXISTS successful_advice;

-- A scored turn qualifies only when all configured samples have passing results.
CREATE VIEW successful_advice AS
SELECT turns.id AS turn_id, turns.fork_id, advices.score, advices.content
FROM turns
JOIN forks ON forks.id = turns.fork_id
JOIN windows ON windows.id = forks.window_id
JOIN settings ON settings.run_id = windows.run_id
JOIN turn_advice ON turn_advice.turn_id = turns.id
JOIN advices ON advices.id = turn_advice.advice_id
WHERE advices.score IS NOT NULL AND settings.t_samples > 0
  AND (SELECT COUNT(*) FROM ts WHERE turn_id = turns.id) = settings.t_samples
  AND NOT EXISTS (
    SELECT 1 FROM ts WHERE turn_id = turns.id
      AND (NOT EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id)
        OR EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id AND passed = 0))
  );

-- Check candidates in score order, stopping at the first successful turn.
CREATE VIEW fork_best_advice AS
SELECT forks.id AS fork_id, forks.window_id, chosen.turn_id, chosen.advice_id, advice.score AS best, advice.content,
  (SELECT position FROM turns WHERE id = chosen.turn_id) AS turn
FROM forks
LEFT JOIN turn_advice AS chosen ON chosen.turn_id = (
  SELECT candidate.turn_id FROM (
    SELECT turns.id AS turn_id, advices.score
    FROM turns
    JOIN turn_advice ON turn_advice.turn_id = turns.id
    JOIN advices ON advices.id = turn_advice.advice_id
    WHERE turns.fork_id = forks.id AND advices.score IS NOT NULL
    ORDER BY advices.score, turns.position LIMIT -1
  ) AS candidate
  WHERE EXISTS (SELECT 1 FROM successful_advice WHERE turn_id = candidate.turn_id)
  LIMIT 1
)
LEFT JOIN advices AS advice ON advice.id = chosen.advice_id;

-- Indexed per-fork aggregates keep this view flattenable, allowing run/window
-- filters to reach the source tables before summary calculations.
CREATE VIEW fork_summary AS
SELECT forks.id, forks.window_id, windows.run_id, forks.position,
  params."cap-strategy" AS strategy,
  (SELECT COUNT(*) FROM turns WHERE fork_id = forks.id) AS turns,
  (SELECT COUNT(*) FROM turns WHERE fork_id = forks.id AND position >= settings.fork_turns) AS solo_turns,
  (SELECT MIN(unixepoch(json_extract(content, '$.timestamp'), 'subsec')) FROM transcript_rows WHERE transcript_id = forks.transcript_id) AS started,
  (SELECT MAX(unixepoch(json_extract(content, '$.timestamp'), 'subsec')) FROM transcript_rows WHERE transcript_id = forks.transcript_id) AS ended,
  best.turn_id, best.advice_id, best.best, best.content, best.turn
FROM fork_best_advice AS best
JOIN forks ON forks.id = best.fork_id
JOIN windows ON windows.id = forks.window_id
LEFT JOIN params ON params.run_id = windows.run_id
LEFT JOIN settings ON settings.run_id = windows.run_id;

CREATE VIEW window_summary AS
SELECT windows.id, forks.run_id, windows.position, params."cap-strategy" AS strategy,
  COALESCE(SUM(forks.turns), 0) AS turns,
  MAX(forks.ended) - MIN(forks.started) AS duration,
  MIN(forks.best) AS best,
  json_extract(json_group_array(forks.advice_id ORDER BY forks.best IS NULL, forks.best, forks.turn, forks.position), '$[0]') AS advice_id,
  json_extract(json_group_array(forks.content ORDER BY forks.best IS NULL, forks.best, forks.turn, forks.position), '$[0]') AS content,
  group_concat(forks.position, ', ' ORDER BY forks.position) FILTER (WHERE forks.solo_turns > 0) AS continued_forks,
  EXISTS (SELECT 1 FROM windows AS next WHERE next.run_id = windows.run_id AND next.position > windows.position) AS has_next
FROM fork_summary AS forks
JOIN windows ON windows.id = forks.window_id
LEFT JOIN params ON params.run_id = windows.run_id
GROUP BY forks.run_id, windows.id
-- Keep windows that have not recorded any forks yet.
UNION ALL
SELECT windows.id, windows.run_id, windows.position, params."cap-strategy",
  0, NULL, NULL, NULL, NULL, NULL,
  EXISTS (SELECT 1 FROM windows AS next WHERE next.run_id = windows.run_id AND next.position > windows.position)
FROM windows
LEFT JOIN params ON params.run_id = windows.run_id
WHERE NOT EXISTS (SELECT 1 FROM forks WHERE window_id = windows.id);

DROP VIEW IF EXISTS best_advices;

CREATE VIEW best_advices AS
SELECT runs.id AS run_id, advice.score AS best, advice.content,
  selected_turn.id AS turn_id, selected_turn.position AS turn,
  selected_fork.position AS fork, selected_window.position AS window
FROM runs
LEFT JOIN turns AS selected_turn ON selected_turn.id = (
    SELECT candidate.turn_id FROM (
      SELECT turns.id AS turn_id, advices.score, settings.t_samples AS expected_samples
      FROM windows JOIN forks ON forks.window_id = windows.id
      JOIN turns ON turns.fork_id = forks.id
      JOIN turn_advice ON turn_advice.turn_id = turns.id
      JOIN advices ON advices.id = turn_advice.advice_id
      JOIN settings ON settings.run_id = windows.run_id
      WHERE windows.run_id = runs.id AND advices.score IS NOT NULL AND settings.t_samples > 0
      -- Keep this ordered subquery separate so only the lowest candidates need test checks.
      ORDER BY advices.score, windows.position, turns.position, forks.position LIMIT -1
    ) AS candidate
    WHERE EXISTS (SELECT 1 FROM successful_advice WHERE turn_id = candidate.turn_id)
    LIMIT 1
)
LEFT JOIN turn_advice AS selected_advice ON selected_advice.turn_id = selected_turn.id
LEFT JOIN advices AS advice ON advice.id = selected_advice.advice_id
LEFT JOIN forks AS selected_fork ON selected_fork.id = selected_turn.fork_id
LEFT JOIN windows AS selected_window ON selected_window.id = selected_fork.window_id;

-- The two display phases share a fork id but select disjoint turn ranges.
CREATE VIEW fork_phase_summary AS
SELECT forks.id, forks.window_id, forks.position, phase.name AS phase,
  params."cap-strategy" AS strategy,
  (SELECT COUNT(*) FROM turns WHERE fork_id = forks.id
    AND (CASE WHEN turns.position >= settings.fork_turns THEN 'solo' ELSE 'parallel' END) = phase.name) AS turns,
  EXISTS (SELECT 1 FROM turns WHERE fork_id = forks.id AND position >= settings.fork_turns) AS continues,
  chosen.turn_id, chosen.advice_id, advice.score AS best, advice.content,
  (SELECT MAX(unixepoch(json_extract(rows.content, '$.timestamp'), 'subsec'))
        - MIN(unixepoch(json_extract(rows.content, '$.timestamp'), 'subsec'))
   FROM turns JOIN transcript_rows AS rows
     ON rows.transcript_id = forks.transcript_id AND rows.position = turns.transcript_position
   WHERE turns.fork_id = forks.id
     AND (CASE WHEN turns.position >= settings.fork_turns THEN 'solo' ELSE 'parallel' END) = phase.name) AS duration
FROM forks
JOIN windows ON windows.id = forks.window_id
LEFT JOIN settings ON settings.run_id = windows.run_id
LEFT JOIN params ON params.run_id = windows.run_id
CROSS JOIN (SELECT 'parallel' AS name UNION ALL SELECT 'solo') AS phase
LEFT JOIN turn_advice AS chosen ON chosen.turn_id = (
  SELECT candidate.turn_id FROM (
    SELECT turns.id AS turn_id, advices.score
    FROM turns
    JOIN turn_advice ON turn_advice.turn_id = turns.id
    JOIN advices ON advices.id = turn_advice.advice_id
    WHERE turns.fork_id = forks.id AND advices.score IS NOT NULL
      AND (CASE WHEN turns.position >= settings.fork_turns THEN 'solo' ELSE 'parallel' END) = phase.name
    ORDER BY advices.score, turns.position LIMIT -1
  ) AS candidate
  WHERE EXISTS (SELECT 1 FROM successful_advice WHERE turn_id = candidate.turn_id)
  LIMIT 1
)
LEFT JOIN advices AS advice ON advice.id = chosen.advice_id
WHERE phase.name = 'parallel' OR EXISTS (
  SELECT 1 FROM turns WHERE fork_id = forks.id AND position >= settings.fork_turns
);

-- Sequential depth counts parallel forks as the same turn positions.
CREATE VIEW run_turn_counts AS
  SELECT windows.run_id,
    MAX(windows.position * (settings.fork_turns + settings.window_solo_turns) + turns.position) + 1 AS total_turns
  FROM windows
  JOIN settings ON settings.run_id = windows.run_id
  JOIN forks ON forks.window_id = windows.id
  JOIN turns ON turns.fork_id = forks.id
  GROUP BY windows.run_id;

-- Lowest-scoring advice per problem and strategy, with deterministic run tie-breaking.
CREATE VIEW best_advice_per_problem AS
WITH ranked AS (
  SELECT
    params.run_id,
    params.problem_id AS problem,
    params."cap-strategy" AS strategy,
    best_advices.best AS score,
    best_advices.content,
    best_advices.turn_id,
    best_advices.window * (settings.fork_turns + settings.window_solo_turns) + best_advices.turn AS sequential_turn,
    best_advices.fork, best_advices.window,
    COALESCE(run_turn_counts.total_turns, 0) AS total_turns,
    ROW_NUMBER() OVER (
      PARTITION BY params.problem_id, params."cap-strategy"
      ORDER BY best_advices.best ASC NULLS LAST, params.run_id
    ) AS rank
  FROM params
  LEFT JOIN run_turn_counts ON run_turn_counts.run_id = params.run_id
  LEFT JOIN settings ON settings.run_id = params.run_id
  LEFT JOIN best_advices ON best_advices.run_id = params.run_id
)
SELECT run_id, problem, strategy, score, content, turn_id, sequential_turn,
  fork, window, total_turns
FROM ranked
WHERE rank = 1;

-- One-based sequential turns; only strict improvements from qualifying advice.
CREATE VIEW advice_improvements AS
WITH ranked_turns AS (
  SELECT
    windows.run_id,
    windows.position * (settings.fork_turns + settings.window_solo_turns) + turns.position + 1 AS turn,
    successful_advice.score AS best_advice,
    turn_advice.advice_id,
    ROW_NUMBER() OVER (
      PARTITION BY windows.run_id, windows.position, turns.position
      ORDER BY successful_advice.score, turns.id
    ) AS rank
  FROM windows
  JOIN settings ON settings.run_id = windows.run_id
  JOIN forks ON forks.window_id = windows.id
  JOIN turns ON turns.fork_id = forks.id
  JOIN successful_advice ON successful_advice.turn_id = turns.id
  JOIN turn_advice ON turn_advice.turn_id = turns.id
), progress AS (
  SELECT run_id, turn, best_advice, advice_id,
    MIN(best_advice) OVER (
      PARTITION BY run_id ORDER BY turn ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ) AS previous_best
  FROM ranked_turns
  WHERE rank = 1
)
SELECT run_id, turn, best_advice, advice_id
FROM progress
WHERE previous_best IS NULL OR best_advice < previous_best;

-- Completed graph samples include exhausted timeout retries; passing still requires all configured samples.
DROP VIEW IF EXISTS graph_turn_scores;
CREATE VIEW graph_turn_scores AS
WITH sample_results AS MATERIALIZED (
 SELECT turn_id, count(passed) AS completed, sum(passed) AS passing FROM ts GROUP BY turn_id
), exhausted_samples AS (
 SELECT t_attempts.turn_id, t_attempts.sample
 FROM t_attempts JOIN turns ON turns.id = t_attempts.turn_id
 JOIN forks ON forks.id = turns.fork_id JOIN windows ON windows.id = forks.window_id
 JOIN settings ON settings.run_id = windows.run_id WHERE t_attempts.timed_out
 GROUP BY t_attempts.turn_id, t_attempts.sample
 HAVING count(*) >= coalesce(settings.t_sample_retries, 0) + 1
), timeout_results AS MATERIALIZED (
 SELECT turn_id, count(*) AS completed FROM exhausted_samples GROUP BY turn_id
)
SELECT turns.id AS turn_id, windows.run_id, windows.position AS window, turns.position,
 windows.position * (settings.fork_turns + settings.window_solo_turns) + turns.position AS depth,
 CASE WHEN settings.t_samples > 0
   AND coalesce(sample_results.completed, 0) + coalesce(timeout_results.completed, 0) = settings.t_samples
   AND sample_results.passing = settings.t_samples THEN advices.score END AS score,
 settings.t_samples > 0 AND coalesce(sample_results.completed, 0) + coalesce(timeout_results.completed, 0) = settings.t_samples AS completed
FROM windows JOIN settings ON settings.run_id = windows.run_id
JOIN forks ON forks.window_id = windows.id JOIN turns ON turns.fork_id = forks.id
LEFT JOIN sample_results ON sample_results.turn_id = turns.id
LEFT JOIN timeout_results ON timeout_results.turn_id = turns.id
LEFT JOIN turn_advice ON turn_advice.turn_id = turns.id
LEFT JOIN advices INDEXED BY graph_advice_score ON advices.id = turn_advice.advice_id;
