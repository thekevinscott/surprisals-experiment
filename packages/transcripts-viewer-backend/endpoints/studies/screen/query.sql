WITH cells AS (
  SELECT screen_cells.run_id, screen_cells.id,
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
    json_object('id', params.run_id, 'arm', params."cap-strategy", 'total_turns', COALESCE(run_turn_counts.total_turns, 0), 'cells', json(COALESCE((
      SELECT json_group_array(json(value) ORDER BY id) FROM cells WHERE cells.run_id = params.run_id
    ), '[]'))) AS value
  FROM params
  LEFT JOIN run_turn_counts ON run_turn_counts.run_id = params.run_id
  WHERE params."cap-strategy" IN ('characters', 'surprisal')
), pairs AS (
  SELECT problem_id,
    json_group_array(json(value) ORDER BY json_extract(value, '$.id')) FILTER (WHERE arm = 'characters') AS characters,
    json_group_array(json(value) ORDER BY json_extract(value, '$.id')) FILTER (WHERE arm = 'surprisal') AS surprisal
  FROM run_rows GROUP BY problem_id ORDER BY problem_id
)
SELECT json_object('problems', json_group_array(json_object('problem', problem_id,
  'characters', json(characters), 'surprisal', json(surprisal)))) AS result
FROM pairs;
