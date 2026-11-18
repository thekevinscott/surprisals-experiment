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
), window_scores AS (
 SELECT run_id, window, min(score) AS score FROM turn_data WHERE score IS NOT NULL GROUP BY run_id, window
), points AS (
 SELECT scores.run_id, scores.window AS x, 100.0 * scores.score / baseline.score AS y,
   run_data.ended IS NULL AND NOT EXISTS (SELECT 1 FROM windows WHERE run_id = scores.run_id AND position > scores.window) AS hollow, 0 AS point_order
 FROM window_scores AS scores JOIN window_scores AS baseline ON baseline.run_id = scores.run_id AND baseline.window = 0
 JOIN run_data ON run_data.id = scores.run_id WHERE baseline.score > 0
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
