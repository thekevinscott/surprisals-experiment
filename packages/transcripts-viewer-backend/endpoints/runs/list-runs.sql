SELECT 
  runs.id, 
  params.problem_id AS problem, 
  params."cap-strategy" AS strategy,
  runs.exit_code, 
  runs.ended, 
  runs.ended_by, 
  runs.error,
  durations.duration,
  coalesce(turn_counts.turns, 0) AS turns,
  best_advices.best
FROM runs 
LEFT JOIN params ON params.run_id = runs.id
LEFT JOIN best_advices ON best_advices.run_id = runs.id
LEFT JOIN (
  SELECT run_id, SUM(unixepoch(ended, 'subsec') - unixepoch(started, 'subsec')) AS duration
  FROM invocations GROUP BY run_id
) AS durations ON durations.run_id = runs.id
LEFT JOIN (
  SELECT windows.run_id, COUNT(*) AS turns
  FROM turns
  JOIN forks ON forks.id = turns.fork_id
  JOIN windows ON windows.id = forks.window_id
  GROUP BY windows.run_id
) AS turn_counts ON turn_counts.run_id = runs.id
ORDER BY runs.id;
