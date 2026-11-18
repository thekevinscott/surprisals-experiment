WITH advice AS (
  SELECT best_advice_per_problem.*, (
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
  ) AS transcripts,
  (SELECT json_group_array(json_object('id', id, 'position', position) ORDER BY position) FROM ts WHERE turn_id = advice_turn.id) AS samples
  FROM best_advice_per_problem
  LEFT JOIN turns AS advice_turn ON advice_turn.id = best_advice_per_problem.turn_id
  LEFT JOIN forks AS advice_fork ON advice_fork.id = advice_turn.fork_id
  LEFT JOIN windows AS advice_window ON advice_window.id = advice_fork.window_id
  LEFT JOIN settings ON settings.run_id = advice_window.run_id
)
SELECT
  problem,
  problems.summary AS summary,
  problems.solution_summary AS solution_summary,
  MAX(run_id) FILTER (WHERE strategy = 'characters') AS char_run_id,
  MAX(transcripts) FILTER (WHERE strategy = 'characters') AS char_transcripts,
  MAX(samples) FILTER (WHERE strategy = 'characters') AS char_samples,
  MAX(best_advice_per_problem.score) FILTER (WHERE strategy = 'characters') AS char,
  MAX(best_advice_per_problem.content) FILTER (WHERE strategy = 'characters') AS char_content,
  MAX(best_advice_per_problem.turn_id) FILTER (WHERE strategy = 'characters') AS char_turn_id,
  MAX(window) FILTER (WHERE strategy = 'characters') AS char_window,
  MAX(fork) FILTER (WHERE strategy = 'characters') AS char_fork,
  MAX(sequential_turn) FILTER (WHERE strategy = 'characters') AS char_turn,
  MAX(total_turns) FILTER (WHERE strategy = 'characters') AS char_total_turns,
  MAX(run_id) FILTER (WHERE strategy = 'surprisal') AS surprisal_run_id,
  MAX(transcripts) FILTER (WHERE strategy = 'surprisal') AS surprisal_transcripts,
  MAX(samples) FILTER (WHERE strategy = 'surprisal') AS surprisal_samples,
  MAX(advices.tokens) FILTER (WHERE strategy = 'surprisal') AS surprisal_tokens,
  MAX(best_advice_per_problem.score) FILTER (WHERE strategy = 'surprisal') AS surprisal,
  MAX(best_advice_per_problem.content) FILTER (WHERE strategy = 'surprisal') AS surprisal_content,
  MAX(best_advice_per_problem.turn_id) FILTER (WHERE strategy = 'surprisal') AS surprisal_turn_id,
  MAX(window) FILTER (WHERE strategy = 'surprisal') AS surprisal_window,
  MAX(fork) FILTER (WHERE strategy = 'surprisal') AS surprisal_fork,
  MAX(sequential_turn) FILTER (WHERE strategy = 'surprisal') AS surprisal_turn,
  MAX(total_turns) FILTER (WHERE strategy = 'surprisal') AS surprisal_total_turns,
  ABS(MAX(sequential_turn) FILTER (WHERE strategy = 'characters')
    - MAX(sequential_turn) FILTER (WHERE strategy = 'surprisal')) AS turn_diff
FROM advice AS best_advice_per_problem
LEFT JOIN turn_advice ON turn_advice.turn_id = best_advice_per_problem.turn_id
LEFT JOIN advices ON advices.id = turn_advice.advice_id
LEFT JOIN problems ON problems.id = best_advice_per_problem.problem
GROUP BY problem
ORDER BY problem;
