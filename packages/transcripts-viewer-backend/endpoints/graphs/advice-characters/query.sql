WITH run_data AS (
 SELECT runs.id, params.problem_id AS problem, params."cap-strategy" AS strategy,
   runs.ended, runs.exit_code, runs.created,
   dense_rank() OVER (ORDER BY params.problem_id) - 1 AS color_index
 FROM runs JOIN params ON params.run_id = runs.id
 WHERE params."cap-strategy" = 'characters'
), scoped_turns AS MATERIALIZED (
 -- Restrict to this arm before classifying samples or reading advice scores.
 SELECT turns.id, windows.run_id, windows.position AS window, turns.position,
   settings.fork_turns, settings.window_solo_turns, settings.t_samples, settings.t_sample_retries
 FROM run_data JOIN windows ON windows.run_id = run_data.id
 JOIN settings ON settings.run_id = windows.run_id
 JOIN forks ON forks.window_id = windows.id JOIN turns ON turns.fork_id = forks.id
), sample_tests AS MATERIALIZED (
 SELECT ts.turn_id, (SELECT min(passed) FROM test_results WHERE t_id = ts.id) AS passed
 FROM scoped_turns JOIN ts ON ts.turn_id = scoped_turns.id
), tested AS MATERIALIZED (
 -- Match report.sql: a tested sample or an exhausted timeout group is a completed evaluation.
 SELECT turn_id, passed FROM sample_tests WHERE passed IS NOT NULL
 UNION ALL
 SELECT t_attempts.turn_id, 0
 FROM scoped_turns JOIN t_attempts ON t_attempts.turn_id = scoped_turns.id
 WHERE t_attempts.timed_out
 GROUP BY t_attempts.turn_id, t_attempts.sample
 HAVING count(*) >= coalesce(scoped_turns.t_sample_retries, 0) + 1
), turn_results AS MATERIALIZED (
 SELECT turn_id, count(*) AS completed, sum(passed) AS passing FROM tested GROUP BY turn_id
), turn_data AS MATERIALIZED (
 SELECT scoped_turns.run_id, scoped_turns.window, scoped_turns.position,
   scoped_turns.window * (scoped_turns.fork_turns + scoped_turns.window_solo_turns) + scoped_turns.position AS depth,
   CASE WHEN scoped_turns.t_samples > 0 AND turn_results.completed = scoped_turns.t_samples
     AND turn_results.passing = scoped_turns.t_samples THEN advices.score END AS score,
   scoped_turns.t_samples > 0 AND turn_results.completed = scoped_turns.t_samples AS completed
 FROM scoped_turns LEFT JOIN turn_results ON turn_results.turn_id = scoped_turns.id
 LEFT JOIN turn_advice ON turn_advice.turn_id = scoped_turns.id LEFT JOIN advices ON advices.id = turn_advice.advice_id
), depths AS (
 SELECT run_id, depth, min(score) AS score,
   row_number() OVER (PARTITION BY run_id ORDER BY depth) AS sequence
 FROM turn_data WHERE completed GROUP BY run_id, depth
), bests AS (
 SELECT *, min(score) OVER (PARTITION BY run_id ORDER BY depth) AS best,
   min(score) OVER (PARTITION BY run_id ORDER BY depth ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS previous_best
 FROM depths
), points AS (
 SELECT run_id, depth AS x, best AS y, 0 AS hollow, 0 AS point_order FROM bests WHERE best IS NOT NULL
 UNION ALL SELECT run_id, depth, score, 0, 1 FROM turn_data WHERE completed AND score IS NOT NULL
), series AS (
 SELECT run_data.*, json_object(
   'cell', id, 'label', problem || ' · ' || id, 'problem', problem,
   'strategy', strategy, 'colorIndex', color_index,
   'running', json(CASE WHEN ended IS NULL THEN 'true' ELSE 'false' END), 'exit_code', exit_code,
   'points', json((SELECT json_group_array(json_array(x,y,hollow)) FROM (SELECT x,y,hollow FROM points WHERE run_id = run_data.id ORDER BY x, point_order))),
   'advice', json((SELECT json_group_array(json_array(x,y)) FROM (SELECT x,y FROM points WHERE run_id = run_data.id AND point_order = 0 ORDER BY x))),
   'passing', json((SELECT json_group_array(json_array(x,y)) FROM (SELECT x,y FROM points WHERE run_id = run_data.id AND point_order = 1 ORDER BY x)))
 ) AS value FROM run_data WHERE EXISTS (SELECT 1 FROM points WHERE run_id = run_data.id)
 AND strategy = 'characters'
), bounds AS (
 SELECT coalesce(min(x),0) AS xmin, coalesce(max(x),1) AS xmax,
   coalesce(min(y),0) AS ymin, coalesce(max(y),1) AS ymax
 FROM points JOIN series ON series.id = points.run_id
), domain AS (
 SELECT json_object('x', json_array(xmin - max(.5,(xmax-xmin)*.05), xmax + max(.5,(xmax-xmin)*.05)),
   'y', json_array(max(0,ymin-max(1,(ymax-ymin)*.05)),ymax+max(1,(ymax-ymin)*.05))) AS value FROM bounds
)
SELECT json_object('arms',json((SELECT json_group_array(strategy) FROM (SELECT DISTINCT strategy FROM series ORDER BY strategy))),
 'series',json((SELECT json_group_array(json(value)) FROM (SELECT value FROM series ORDER BY strategy,problem,id))),
 'domains',json_object('advice',json(domain.value),'surprisal',json(domain.value),'plot',json(domain.value))) AS graph FROM domain;
