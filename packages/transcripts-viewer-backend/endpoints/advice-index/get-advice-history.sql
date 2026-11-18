-- :run_id identifies the displayed winner's run. Turns are one-based.
SELECT json_group_array(json_object(
  'best_advice', history.best_advice,
  'turn', history.turn,
  'advice_id', history.advice_id,
  'content', advices.content,
  'tokens', json(advices.tokens)
) ORDER BY history.turn) AS history
FROM advice_improvements AS history
JOIN advices ON advices.id = history.advice_id
WHERE history.run_id = :run_id;
