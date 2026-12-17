SELECT
  runs.id,
  params.problem_id AS problem,
  params."cap-strategy" AS strategy,
  runs.exit_code,
  runs.ended,
  runs.ended_by,
  runs.error,
  (
    SELECT SUM(unixepoch(ended, 'subsec') - unixepoch(started, 'subsec'))
    FROM invocations WHERE run_id = runs.id
  ) AS duration,
  (SELECT COUNT(*) FROM windows WHERE run_id = runs.id) AS windows,
  (SELECT best FROM best_advices WHERE run_id = runs.id) AS best
FROM runs
LEFT JOIN params ON params.run_id = runs.id
WHERE runs.id = ?;
