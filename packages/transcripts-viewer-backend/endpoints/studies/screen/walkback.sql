WITH chain AS MATERIALIZED (
  SELECT history.run_id, history.advice_id, history.turn,
    row_number() OVER (ORDER BY history.turn DESC) - 1 AS walkback_position
  FROM advice_improvements AS history WHERE history.run_id = :run
), screens AS MATERIALIZED (
  SELECT screen_cells.id, results.advice_id, results.passed,
    CASE WHEN json_array_length(results.all_passed) != 20 OR EXISTS (
      SELECT 1 FROM json_each(results.all_passed) WHERE type NOT IN ('true', 'false')
    ) THEN 'UNFINISHED'
    WHEN results.passed >= 18 THEN 'PASS' ELSE 'FAIL' END AS status
  FROM screen_cells JOIN screen_results AS results ON results.cell_id = screen_cells.id
  WHERE screen_cells.run_id = :run
), points AS MATERIALIZED (
  SELECT chain.advice_id AS id, chain.walkback_position AS steps_back,
    chain.turn,
    count(*) OVER () - 1 - walkback_position AS position,
    advices.content, length(advices.content) AS length,
    CASE WHEN advices.tokens IS NOT NULL THEN advices.score END AS bits,
    CASE WHEN EXISTS (SELECT 1 FROM screens WHERE screens.advice_id = chain.advice_id AND status = 'PASS') THEN 'PASS'
      WHEN EXISTS (SELECT 1 FROM screens WHERE screens.advice_id = chain.advice_id AND status = 'FAIL') THEN 'FAIL'
      WHEN EXISTS (SELECT 1 FROM screens WHERE screens.advice_id = chain.advice_id) THEN 'UNFINISHED' ELSE 'UNSCREENED' END AS status,
    (SELECT json_group_array(json_object('id', id, 'status', status, 'passed', passed) ORDER BY id)
      FROM screens WHERE screens.advice_id = chain.advice_id) AS screens
  FROM chain JOIN advices ON advices.id = chain.advice_id
), choices AS (
  SELECT
    (SELECT id FROM points WHERE EXISTS (
      SELECT 1 FROM screens WHERE screens.advice_id = points.id AND status = 'PASS'
    ) ORDER BY steps_back LIMIT 1) AS accepted_id,
    (SELECT id FROM points WHERE NOT EXISTS (
      SELECT 1 FROM screens WHERE screens.advice_id = points.id AND status IN ('PASS', 'FAIL')
    ) ORDER BY steps_back LIMIT 1) AS next_id
)
SELECT json_object('id', :run, 'problem', params.problem_id, 'arm', params."cap-strategy",
  'accepted', json((SELECT json_object('id',id,'turn',turn,'steps_back',steps_back,'position',position,'length',length,'content',content,'bits',bits,'screens',json(screens))
    FROM points WHERE id = accepted_id)),
  'next', json((SELECT json_object('id',id,'steps_back',steps_back,'position',position) FROM points WHERE id = next_id)),
  'max_length', (SELECT max(length) FROM points), 'count', (SELECT count(*) FROM points),
  'final_length', (SELECT length FROM points WHERE steps_back = 0),
  'accepted_id', CASE WHEN accepted_id IS NOT NULL THEN accepted_id
    WHEN EXISTS (SELECT 1 FROM screens WHERE advice_id IS NULL AND status = 'PASS') THEN 'question' END,
  'next_id', CASE WHEN next_id IS NOT NULL THEN next_id
    WHEN NOT EXISTS (SELECT 1 FROM screens WHERE advice_id IS NULL AND status IN ('PASS', 'FAIL')) THEN 'question' END,
  'question', CASE WHEN accepted_id IS NULL AND next_id IS NULL OR EXISTS (
    SELECT 1 FROM screens WHERE advice_id IS NULL
  ) THEN problems."question.txt" END,
  'question_screens', json((SELECT json_group_array(json_object('id', id, 'status', status, 'passed', passed) ORDER BY id)
    FROM screens WHERE advice_id IS NULL)),
  'points', json((SELECT json_group_array(json_object('id', id, 'content', content,
    'length', length, 'bits', bits, 'turn', turn, 'position', position, 'steps_back', steps_back, 'status', status, 'screens', json(screens)) ORDER BY position)
    FROM points))) AS result
FROM choices JOIN params ON params.run_id = :run
LEFT JOIN problems ON problems.id = params.problem_id;
