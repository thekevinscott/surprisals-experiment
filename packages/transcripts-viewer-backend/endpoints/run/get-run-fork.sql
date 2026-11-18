SELECT turns.id, turns.fork_id, turns.position, turns.transcript_position, forks.transcript_id,
  turn_advice.advice_id, advices.score AS advice_score, params."cap-strategy" AS strategy,
  NULL AS duration,
  (SELECT json_group_array(json_object('id', samples.id, 'position', samples.position,
    'total', samples.total, 'passed', samples.passed,
    'status', CASE WHEN samples.total = 0 THEN NULL
                   WHEN samples.passed = samples.total THEN 'passed' ELSE 'failed' END,
    'cases', json(samples.cases)))
   FROM (
     SELECT ts.id, ts.position,
       COUNT(test_results.id) AS total,
       COALESCE(SUM(test_results.passed), 0) AS passed,
       json_group_array(json_object('index', test_results.test, 'status', test_results.status) ORDER BY test_results.test)
         FILTER (WHERE test_results.id IS NOT NULL) AS cases
     FROM ts LEFT JOIN test_results ON test_results.t_id = ts.id
     WHERE ts.turn_id = turns.id
     GROUP BY ts.id ORDER BY ts.position
   ) AS samples) AS samples
FROM turns
JOIN forks ON forks.id = turns.fork_id
JOIN windows ON windows.id = forks.window_id
LEFT JOIN settings ON settings.run_id = windows.run_id
LEFT JOIN params ON params.run_id = windows.run_id
LEFT JOIN turn_advice ON turn_advice.turn_id = turns.id
LEFT JOIN advices ON advices.id = turn_advice.advice_id
WHERE turns.fork_id = ?
  AND (CASE WHEN turns.position >= settings.fork_turns THEN 'solo' ELSE 'parallel' END) = ?
ORDER BY turns.position;
