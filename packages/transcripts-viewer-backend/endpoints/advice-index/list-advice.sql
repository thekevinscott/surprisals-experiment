SELECT
  problem,
  problems.summary AS summary,
  problems.solution_summary AS solution_summary,
  MAX(run_id) FILTER (WHERE strategy = 'characters') AS char_run_id,
  MAX(best_advice_per_problem.score) FILTER (WHERE strategy = 'characters') AS char,
  MAX(best_advice_per_problem.content) FILTER (WHERE strategy = 'characters') AS char_content,
  MAX(best_advice_per_problem.turn_id) FILTER (WHERE strategy = 'characters') AS char_turn_id,
  MAX(window) FILTER (WHERE strategy = 'characters') AS char_window,
  MAX(fork) FILTER (WHERE strategy = 'characters') AS char_fork,
  MAX(sequential_turn) FILTER (WHERE strategy = 'characters') AS char_turn,
  MAX(total_turns) FILTER (WHERE strategy = 'characters') AS char_total_turns,
  MAX(run_id) FILTER (WHERE strategy = 'surprisal') AS surprisal_run_id,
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
FROM best_advice_per_problem
LEFT JOIN turn_advice ON turn_advice.turn_id = best_advice_per_problem.turn_id
LEFT JOIN advices ON advices.id = turn_advice.advice_id
LEFT JOIN problems ON problems.id = best_advice_per_problem.problem
GROUP BY problem
ORDER BY problem;
