WITH ranked_turns AS (
  SELECT
    windows.run_id,
    windows.position * (settings.fork_turns + settings.window_solo_turns) + turns.position + 1 AS turn,
    successful_advice.score AS best_advice,
    turn_advice.advice_id,
    ROW_NUMBER() OVER (
      PARTITION BY windows.run_id, windows.position, turns.position
      ORDER BY successful_advice.score, turns.id
    ) AS rank
  FROM windows
  JOIN settings ON settings.run_id = windows.run_id
  JOIN forks ON forks.window_id = windows.id
  JOIN turns ON turns.fork_id = forks.id
  JOIN successful_advice ON successful_advice.turn_id = turns.id
  JOIN turn_advice ON turn_advice.turn_id = turns.id
), progress AS (
  SELECT run_id, turn, best_advice, advice_id,
    MIN(best_advice) OVER (
      PARTITION BY run_id ORDER BY turn ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ) AS previous_best
  FROM ranked_turns
  WHERE rank = 1
)
SELECT run_id, turn, best_advice, advice_id
FROM progress
WHERE previous_best IS NULL OR best_advice < previous_best
