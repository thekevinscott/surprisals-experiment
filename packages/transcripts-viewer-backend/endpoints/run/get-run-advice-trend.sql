WITH scope AS (SELECT ? AS window_id, ? AS fork_id, ? AS phase), run AS (
  SELECT runs.id, runs.ended, runs.exit_code, params.problem_id AS problem,
    params."cap-strategy" AS strategy, settings.fork_turns,
    settings.window_solo_turns, settings.t_samples
  FROM runs
  LEFT JOIN params ON params.run_id = runs.id
  LEFT JOIN settings ON settings.run_id = runs.id
  WHERE runs.id = ?
), fork_data AS (
  SELECT forks.id, windows.position AS window, forks.position AS fork,
    CASE WHEN windows.position = 0 THEN 0
      ELSE windows.position * (run.fork_turns + run.window_solo_turns) END AS start,
    row_number() OVER (ORDER BY windows.position, forks.position) - 1 AS color_index
  FROM run JOIN windows ON windows.run_id = run.id
  JOIN forks ON forks.window_id = windows.id
  CROSS JOIN scope
  WHERE (scope.window_id IS NULL OR windows.id = scope.window_id)
    AND (scope.fork_id IS NULL OR forks.id = scope.fork_id)
), points AS (
  SELECT turns.id, turns.fork_id, turns.position AS turn,
    fork_data.start + turns.position AS depth, advices.score,
    coalesce(run.t_samples > 0
      AND (SELECT COUNT(*) FROM ts WHERE turn_id = turns.id) = run.t_samples
      AND NOT EXISTS (
        SELECT 1 FROM ts WHERE turn_id = turns.id
          AND (NOT EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id)
            OR EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id AND passed = 0))
      ), 0) AS passed
  FROM fork_data JOIN turns ON turns.fork_id = fork_data.id
  JOIN turn_advice ON turn_advice.turn_id = turns.id
  JOIN advices ON advices.id = turn_advice.advice_id
  CROSS JOIN run
  CROSS JOIN scope
  WHERE advices.score IS NOT NULL
    AND (scope.phase IS NULL OR
      CASE WHEN turns.position >= run.fork_turns THEN 'solo' ELSE 'parallel' END = scope.phase)
), point_bounds AS (
  SELECT coalesce(min(depth), 0) AS x_min, coalesce(max(depth), 1) AS x_max,
    coalesce(min(score), 0) AS y_min, coalesce(max(score), 1) AS y_max
  FROM points
), bounds AS (
  SELECT
    x_min - max(0.5, (x_max - x_min) * 0.05) AS x_min,
    x_max + max(0.5, (x_max - x_min) * 0.05) AS x_max,
    max(0, y_min - max(1, (y_max - y_min) * 0.05)) AS y_min,
    y_max + max(1, (y_max - y_min) * 0.05) AS y_max,
    max(0, exp(ln(y_min + 1) - max(0.05, (ln(y_max + 1) - ln(y_min + 1)) * 0.05)) - 1) AS log_y_min,
    exp(ln(y_max + 1) + max(0.05, (ln(y_max + 1) - ln(y_min + 1)) * 0.05)) - 1 AS log_y_max
  FROM point_bounds
), series AS (
  SELECT fork_data.window, fork_data.fork, json_object(
    'cell', fork_data.id, 'window', fork_data.window, 'fork', fork_data.fork,
    'strategy', run.strategy, 'problem', run.problem, 'colorIndex', fork_data.color_index,
    'running', json(CASE WHEN run.ended IS NULL THEN 'true' ELSE 'false' END),
    'exit_code', run.exit_code,
    'label', 'Window ' || fork_data.window || ' · Fork ' || fork_data.fork,
    'continues', json(CASE WHEN EXISTS (
      SELECT 1 FROM turns WHERE fork_id = fork_data.id AND position >= run.fork_turns
    ) THEN 'true' ELSE 'false' END),
    'scored', json((SELECT json_group_array(json_array(depth, json(format('%!.17g', score)), json(CASE WHEN passed THEN 'true' ELSE 'false' END)))
      FROM (SELECT depth, score, passed FROM points WHERE fork_id = fork_data.id ORDER BY depth, id)))
  ) AS value
  FROM fork_data CROSS JOIN run
)
SELECT json_object(
  'arms', json_array(run.strategy),
  'series', json((SELECT json_group_array(json(value)) FROM (SELECT value FROM series ORDER BY window, fork))),
  'windowPositions', json((SELECT json_group_array(json_object('id', position, 'depth',
    CASE WHEN position = 0 THEN 0 ELSE position * (run.fork_turns + run.window_solo_turns) END))
    FROM (SELECT position FROM windows CROSS JOIN scope WHERE run_id = run.id AND (scope.window_id IS NULL OR windows.id = scope.window_id) ORDER BY position))),
  'domains', json_object(
    'advice', json_object('x', json_array(bounds.x_min, bounds.x_max), 'y', json_array(bounds.y_min, bounds.y_max), 'logY', json_array(bounds.log_y_min, bounds.log_y_max)),
    'surprisal', json_object('x', json_array(bounds.x_min, bounds.x_max), 'y', json_array(bounds.y_min, bounds.y_max), 'logY', json_array(bounds.log_y_min, bounds.log_y_max))
  )
) AS graph
FROM run CROSS JOIN bounds;
