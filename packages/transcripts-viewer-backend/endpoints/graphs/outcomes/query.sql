WITH run_data AS (
 SELECT runs.*, params.problem_id AS problem, params."cap-strategy" AS strategy,
   row_number() OVER (PARTITION BY params."cap-strategy" ORDER BY params.problem_id,runs.id) AS row_number,
   CASE WHEN runs.ended IS NULL THEN 0 WHEN runs.exit_code = 0 THEN 2 ELSE 4 END AS color_index,
   coalesce((SELECT started FROM invocations WHERE run_id = runs.id ORDER BY position DESC LIMIT 1),runs.created) AS started
 FROM runs JOIN params ON params.run_id = runs.id
), points AS (
 SELECT id AS run_id, 0 AS x, row_number AS y, 0 AS hollow, 0 AS point_order FROM run_data WHERE started IS NOT NULL
 UNION ALL SELECT id, (unixepoch(coalesce(ended,datetime('now'))) - unixepoch(started)) / 60.0,
 row_number, ended IS NULL, 0 FROM run_data WHERE started IS NOT NULL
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
