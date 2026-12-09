WITH RECURSIVE documents AS MATERIALIZED (
  SELECT transcript_id AS id,
    group_concat(json_extract(content, '$'), char(10) ORDER BY position) AS content
  FROM transcript_rows WHERE transcript_id GLOB 'walkback/runs/*/summary.json'
  GROUP BY transcript_id
), summaries AS (
  SELECT id, content, 'runs/' || json_extract(content, '$.source_run') AS run_id,
    json_extract(content, '$.accepted') AS accepted,
    json_extract(content, '$.steps_back') AS steps_back
  FROM documents
), walkbacks AS MATERIALIZED (
  SELECT summaries.run_id, summaries.id,
    json_object('id', summaries.id,
      'accepted', CASE WHEN summaries.accepted IS NOT NULL THEN json_object(
        'advice_id', CASE WHEN summaries.accepted = 'question' THEN 'question' ELSE summaries.run_id || '/' || summaries.accepted END,
        'content', CASE WHEN summaries.accepted = 'question' THEN problems."question.txt" ELSE accepted_advice.content END,
        'steps_back', summaries.steps_back,
        'passed', (SELECT json_extract(value, '$.passed') FROM json_each(summaries.content, '$.history')
          WHERE json_extract(value, '$.advice') = summaries.accepted)) END,
      'history', json((SELECT json_group_array(json_object(
        'advice_id', CASE WHEN json_extract(step.value, '$.advice') = 'question' THEN 'question'
          ELSE summaries.run_id || '/' || json_extract(step.value, '$.advice') END,
        'passed', json_extract(step.value, '$.passed'),
        'content', CASE WHEN json_extract(step.value, '$.advice') = 'question' THEN problems."question.txt" ELSE advice.content END
      ) ORDER BY step.key)
        FROM json_each(summaries.content, '$.history') AS step
        LEFT JOIN advices AS advice ON advice.id = summaries.run_id || '/' || json_extract(step.value, '$.advice')))
    ) AS value
  FROM summaries JOIN params ON params.run_id = summaries.run_id
  LEFT JOIN problems ON problems.id = params.problem_id
  LEFT JOIN advices AS accepted_advice ON accepted_advice.id = summaries.run_id || '/' || summaries.accepted
), cells AS (
  SELECT screen_cells.run_id, screen_cells.id, advices.score,
    json_object('id', screen_cells.id, 'advice_id', results.advice_id,
      'is_question', results.cell_id IS NOT NULL AND results.advice_id IS NULL,
      'effort', screen_cells.effort,
      'content', CASE WHEN results.advice_id IS NULL AND results.cell_id IS NOT NULL THEN problems."question.txt" ELSE advices.content END,
      'length', length(CASE WHEN results.advice_id IS NULL AND results.cell_id IS NOT NULL THEN problems."question.txt" ELSE advices.content END),
      'passed', results.passed,
      'status', CASE WHEN results.cell_id IS NULL THEN 'RUNNING'
        WHEN json_array_length(results.all_passed) != 20 OR EXISTS (
          SELECT 1 FROM json_each(results.all_passed) WHERE type NOT IN ('true', 'false')
        ) THEN 'UNFINISHED'
        WHEN results.passed >= 18 THEN 'PASS' ELSE 'FAIL' END,
      'samples', json(COALESCE((SELECT json_group_array(json_object('position', key, 'passed', value) ORDER BY key)
        FROM json_each(results.all_passed)), '[]'))) AS value
  FROM screen_cells
  LEFT JOIN screen_results AS results ON results.cell_id = screen_cells.id
  LEFT JOIN advices ON advices.id = results.advice_id
  JOIN params ON params.run_id = screen_cells.run_id
  LEFT JOIN problems ON problems.id = params.problem_id
), run_rows AS (
  SELECT params.problem_id, params."cap-strategy" AS arm,
    json_object('id', params.run_id, 'arm', params."cap-strategy", 'total_turns', COALESCE(run_turn_counts.total_turns, 0),
      'walkbacks', json((SELECT json_group_array(json(value) ORDER BY id) FROM walkbacks WHERE walkbacks.run_id = params.run_id)),
      'accepted_ids', json((SELECT json_group_array(json_extract(value, '$.accepted.advice_id')) FROM walkbacks
        WHERE walkbacks.run_id = params.run_id AND json_type(value, '$.accepted') = 'object')),
      'cells', json(COALESCE((
      SELECT json_group_array(json(value) ORDER BY score ASC NULLS LAST, id) FROM cells WHERE cells.run_id = params.run_id
    ), '[]'))) AS value
  FROM params
  LEFT JOIN run_turn_counts ON run_turn_counts.run_id = params.run_id
  WHERE params."cap-strategy" IN ('characters', 'surprisal')
), outcomes AS MATERIALIZED (
  SELECT params."cap-strategy" AS arm, params.run_id, params.problem_id, summaries.accepted, summaries.steps_back,
    CASE WHEN json_extract(summaries.content, '$.history[0].advice') = 'question'
      THEN problems."question.txt" ELSE final.content END AS final_advice,
    CASE WHEN summaries.accepted = 'question' THEN problems."question.txt" ELSE accepted.content END AS accepted_advice,
    CASE WHEN params."cap-strategy" = 'characters' THEN length(final.content)
      WHEN final.tokens IS NOT NULL THEN final.score END AS final_score,
    CASE WHEN params."cap-strategy" = 'characters' THEN length(accepted.content)
      WHEN accepted.tokens IS NOT NULL THEN accepted.score END AS accepted_score
  FROM params LEFT JOIN summaries ON summaries.run_id = params.run_id
  LEFT JOIN problems ON problems.id = params.problem_id
  LEFT JOIN advices AS final ON final.id = summaries.run_id || '/' || json_extract(summaries.content, '$.history[0].advice')
  LEFT JOIN advices AS accepted ON accepted.id = summaries.run_id || '/' || summaries.accepted
  WHERE params."cap-strategy" IN ('characters', 'surprisal')
), score_costs AS (
  SELECT *, 100.0 * (accepted_score - final_score) / nullif(final_score, 0) AS percent,
    accepted_score - final_score AS absolute
  FROM outcomes WHERE accepted IS NOT NULL
), cost_arms AS (
  SELECT arm, count(*) AS n, count(*) FILTER (WHERE percent = 0) AS unchanged,
    avg(final_score) AS mean_final, avg(accepted_score) AS mean_accepted,
    avg(percent) AS mean_percent, avg(absolute) AS mean_absolute,
    json_group_array(json_object('run', run_id, 'problem', problem_id, 'steps_back', steps_back,
      'final', final_score, 'accepted', accepted_score, 'percent', percent, 'absolute', absolute,
      'final_advice', final_advice, 'accepted_advice', accepted_advice) ORDER BY run_id) AS points
  FROM score_costs GROUP BY arm
), densities AS (
  SELECT *, length(final_advice) AS final_chars, length(accepted_advice) AS accepted_chars,
    1.0 * final_score / nullif(length(final_advice), 0) AS final_density,
    1.0 * accepted_score / nullif(length(accepted_advice), 0) AS accepted_density
  FROM score_costs WHERE arm = 'surprisal'
), density_costs AS (
  SELECT *, accepted_density - final_density AS density_absolute,
    100.0 * (accepted_density - final_density) / nullif(final_density, 0) AS density_percent
  FROM densities
), density_arm AS (
  SELECT json_object('arm', 'surprisal_density', 'n', count(*),
    'unchanged', count(*) FILTER (WHERE accepted_density = final_density),
    'mean_final', avg(final_density), 'mean_accepted', avg(accepted_density),
    'mean_percent', avg(density_percent), 'mean_absolute', avg(density_absolute),
    'points', json_group_array(json_object('run', run_id, 'problem', problem_id, 'steps_back', steps_back,
      'final_bits', final_score, 'final_chars', final_chars, 'accepted_bits', accepted_score, 'accepted_chars', accepted_chars,
      'final', final_density, 'accepted', accepted_density, 'percent', density_percent, 'absolute', density_absolute,
      'final_advice', final_advice, 'accepted_advice', accepted_advice) ORDER BY run_id)) AS value
  FROM density_costs GROUP BY arm
), ranked AS (
  SELECT arm, steps_back, row_number() OVER (PARTITION BY arm ORDER BY steps_back) AS position,
    count(*) OVER (PARTITION BY arm) AS n
  FROM outcomes WHERE accepted IS NOT NULL
), numeric_steps(step) AS (
  SELECT 0 UNION ALL SELECT step + 1 FROM numeric_steps
  WHERE step < (SELECT max(steps_back) FROM outcomes WHERE accepted != 'question')
), buckets AS (
  SELECT step AS ordering, CAST(step AS TEXT) AS label, step FROM numeric_steps
  UNION ALL SELECT 1000000, 'Walking', NULL WHERE EXISTS (SELECT 1 FROM outcomes WHERE accepted IS NULL)
  UNION ALL SELECT 1000001, 'Original question', NULL WHERE EXISTS (SELECT 1 FROM outcomes WHERE accepted = 'question')
), histogram AS (
  SELECT buckets.ordering, buckets.label,
    count(*) FILTER (WHERE outcomes.arm = 'characters') AS characters,
    count(*) FILTER (WHERE outcomes.arm = 'surprisal') AS surprisal
  FROM buckets LEFT JOIN outcomes ON
    (buckets.step = outcomes.steps_back AND outcomes.accepted != 'question') OR
    (buckets.label = 'Walking' AND outcomes.accepted IS NULL) OR
    (buckets.label = 'Original question' AND outcomes.accepted = 'question')
  GROUP BY buckets.ordering, buckets.label
), totals AS (
  SELECT arm, count(*) AS n, count(accepted) AS accepted,
    (SELECT avg(steps_back) FROM ranked WHERE ranked.arm = outcomes.arm
      AND position IN ((ranked.n + 1) / 2, (ranked.n + 2) / 2)) AS median
  FROM outcomes GROUP BY arm
), pairs AS (
  SELECT problem_id,
    json_group_array(json(value) ORDER BY json_extract(value, '$.id')) FILTER (WHERE arm = 'characters') AS characters,
    json_group_array(json(value) ORDER BY json_extract(value, '$.id')) FILTER (WHERE arm = 'surprisal') AS surprisal
  FROM run_rows GROUP BY problem_id ORDER BY problem_id
)
SELECT json_object('steps_back', json_object(
  'buckets', json((SELECT json_group_array(json_object('label', label, 'characters', characters, 'surprisal', surprisal) ORDER BY ordering) FROM histogram)),
  'arms', json((SELECT json_group_array(json_object('arm', arm, 'n', n, 'accepted', accepted, 'median', median) ORDER BY arm) FROM totals))),
  'walkback_cost', json((SELECT json_group_array(json_object('arm', arm, 'n', n, 'unchanged', unchanged,
    'mean_final', mean_final, 'mean_accepted', mean_accepted, 'mean_percent', mean_percent, 'mean_absolute', mean_absolute,
    'points', json(points)) ORDER BY arm) FROM cost_arms)),
  'walkback_density_cost', json((SELECT value FROM density_arm)),
  'problems', json_group_array(json_object('problem', problem_id,
  'characters', json(characters), 'surprisal', json(surprisal)))) AS result
FROM pairs;
