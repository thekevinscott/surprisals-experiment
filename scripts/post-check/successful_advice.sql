SELECT turns.id AS turn_id, turns.fork_id, advices.score, advices.content
FROM turns
JOIN forks ON forks.id = turns.fork_id
JOIN windows ON windows.id = forks.window_id
JOIN settings ON settings.run_id = windows.run_id
JOIN turn_advice ON turn_advice.turn_id = turns.id
JOIN advices ON advices.id = turn_advice.advice_id
WHERE advices.score IS NOT NULL AND settings.t_samples > 0
  AND (SELECT COUNT(*) FROM ts WHERE turn_id = turns.id) = settings.t_samples
  AND NOT EXISTS (
    SELECT 1 FROM ts WHERE turn_id = turns.id
      AND (NOT EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id)
        OR EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id AND passed = 0))
  )
