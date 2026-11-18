WITH run_data AS (
 SELECT runs.id, params.problem_id AS problem, params."cap-strategy" AS strategy,
   runs.ended, runs.exit_code, runs.created,
   dense_rank() OVER (ORDER BY params.problem_id) - 1 AS color_index
 FROM runs JOIN params ON params.run_id = runs.id
), sample_tests AS MATERIALIZED (
 SELECT turn_id, (SELECT min(passed) FROM test_results WHERE t_id = ts.id) AS passed FROM ts
), tested AS MATERIALIZED (
 -- Match report.sql: a tested sample or an exhausted timeout group is a completed evaluation.
 SELECT turn_id, passed FROM sample_tests WHERE passed IS NOT NULL
 UNION ALL
 SELECT t_attempts.turn_id, 0
 FROM t_attempts JOIN turns ON turns.id = t_attempts.turn_id
 JOIN forks ON forks.id = turns.fork_id JOIN windows ON windows.id = forks.window_id
 JOIN settings ON settings.run_id = windows.run_id WHERE t_attempts.timed_out
 GROUP BY t_attempts.turn_id, t_attempts.sample
 HAVING count(*) >= coalesce(settings.t_sample_retries, 0) + 1
), turn_results AS MATERIALIZED (
 SELECT turn_id, count(*) AS completed, sum(passed) AS passing FROM tested GROUP BY turn_id
), turn_data AS MATERIALIZED (
 SELECT windows.run_id, windows.position AS window, turns.position,
   windows.position * (settings.fork_turns + settings.window_solo_turns) + turns.position AS depth,
   CASE WHEN settings.t_samples > 0 AND turn_results.completed = settings.t_samples
     AND turn_results.passing = settings.t_samples THEN advices.score END AS score,
   settings.t_samples > 0 AND turn_results.completed = settings.t_samples AS completed
 FROM windows JOIN settings ON settings.run_id = windows.run_id
 JOIN forks ON forks.window_id = windows.id JOIN turns ON turns.fork_id = forks.id
 LEFT JOIN turn_results ON turn_results.turn_id = turns.id
 LEFT JOIN turn_advice ON turn_advice.turn_id = turns.id LEFT JOIN advices ON advices.id = turn_advice.advice_id
), depths AS (
 SELECT run_id, depth, min(score) AS score,
   row_number() OVER (PARTITION BY run_id ORDER BY depth) AS sequence
 FROM turn_data WHERE completed GROUP BY run_id, depth
), bests AS (
 SELECT *, min(score) OVER (PARTITION BY run_id ORDER BY depth) AS best,
   min(score) OVER (PARTITION BY run_id ORDER BY depth ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS previous_best
 FROM depths
), counters AS (
 SELECT *, sequence - coalesce(max(CASE WHEN score IS NOT NULL AND (previous_best IS NULL OR score < previous_best) THEN sequence END)
   OVER (PARTITION BY run_id ORDER BY depth), 0) AS since
 FROM bests
), progress AS (
 SELECT *, lag(since) OVER (PARTITION BY run_id ORDER BY depth) AS preceding_wait,
   row_number() OVER (PARTITION BY run_id ORDER BY depth DESC) AS reverse_position
 FROM counters
), points AS (
 SELECT run_id, best AS x, preceding_wait AS y, 0 AS hollow, depth AS point_order FROM progress
 WHERE score < previous_best
 UNION ALL SELECT run_id,best,since,1,depth FROM progress WHERE reverse_position = 1 AND best IS NOT NULL
), series AS (
 SELECT run_data.*, json_object(
   'cell', id, 'label', problem || ' · ' || id, 'problem', problem,
   'strategy', strategy, 'colorIndex', color_index,
   'running', json(CASE WHEN ended IS NULL THEN 'true' ELSE 'false' END), 'exit_code', exit_code,
   'points', json((SELECT json_group_array(json_array(x,y,hollow)) FROM (SELECT x,y,hollow FROM points WHERE run_id = run_data.id ORDER BY x, point_order)))
 ) AS value FROM run_data WHERE EXISTS (SELECT 1 FROM points WHERE run_id = run_data.id)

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
