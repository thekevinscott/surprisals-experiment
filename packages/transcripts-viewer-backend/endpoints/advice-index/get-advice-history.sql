WITH overlay AS MATERIALIZED (
  -- SCREEN_WALKBACK
), overlay_points AS MATERIALIZED (
  SELECT value FROM overlay, json_each(overlay.result, '$.points')
)
-- :run_id identifies the displayed winner's run. Turns are one-based.
SELECT json_group_array(json_object(
  'best_advice', history.best_advice,
  'turn', history.turn,
  'turn_id', advice_turn.id,
  'samples', (SELECT json_group_array(json_object('id', id, 'position', position) ORDER BY position) FROM ts WHERE turn_id = advice_turn.id),
  'advice_id', history.advice_id,
  'length', length(advices.content),
  'screens', json(COALESCE((SELECT json_extract(value,'$.screens') FROM overlay_points WHERE json_extract(value,'$.id') = history.advice_id), '[]')),
  'screen_status', (SELECT json_extract(value,'$.status') FROM overlay_points WHERE json_extract(value,'$.id') = history.advice_id),
  'content', advices.content,
  'tokens', json(advices.tokens),
  'transcripts', (
    SELECT json_group_array(json_object(
      'window', prior.position, 'transcript_id', fork.transcript_id,
      'position', target.transcript_position
    ) ORDER BY prior.position)
    FROM windows AS prior
    JOIN forks AS fork ON fork.window_id = prior.id
    JOIN turns AS target ON target.id = CASE
      WHEN prior.id = advice_window.id THEN advice_turn.id
      ELSE (SELECT id FROM turns WHERE fork_id = fork.id ORDER BY position DESC LIMIT 1)
    END
    WHERE prior.run_id = advice_window.run_id
      AND prior.position <= advice_window.position
      AND ((prior.id = advice_window.id AND fork.id = advice_fork.id)
        OR (prior.position < advice_window.position AND EXISTS (
          SELECT 1 FROM turns WHERE fork_id = fork.id AND position >= settings.fork_turns
        )))
  )
) ORDER BY history.turn) AS history,
max(COALESCE(max(length(advices.content)), 0), COALESCE((SELECT json_extract(result,'$.accepted.length') FROM overlay), 0)) AS max_length,
max(COALESCE(max(history.best_advice), 0), COALESCE((SELECT json_extract(result,'$.accepted.bits') FROM overlay), 0)) AS max_score,
(SELECT json_remove(result, '$.points') FROM overlay) AS screening
FROM advice_improvements AS history
JOIN advices ON advices.id = history.advice_id
JOIN settings ON settings.run_id = history.run_id
JOIN windows AS advice_window ON advice_window.run_id = history.run_id
  AND advice_window.position = (history.turn - 1) / (settings.fork_turns + settings.window_solo_turns)
JOIN turns AS advice_turn ON advice_turn.id = (
  SELECT turns.id
  FROM forks
  JOIN turns ON turns.fork_id = forks.id
  JOIN turn_advice ON turn_advice.turn_id = turns.id
  JOIN successful_advice ON successful_advice.turn_id = turns.id
  WHERE forks.window_id = advice_window.id
    AND turns.position = (history.turn - 1) % (settings.fork_turns + settings.window_solo_turns)
    AND turn_advice.advice_id = history.advice_id
  ORDER BY turns.id LIMIT 1
)
JOIN forks AS advice_fork ON advice_fork.id = advice_turn.fork_id
WHERE history.run_id = :run_id;
