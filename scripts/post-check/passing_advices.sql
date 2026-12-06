-- Shared tail after WITH candidates AS (...). Order is final first, then earlier
-- passing turns, using the same score/window/turn/fork final as read_progress.
passing AS (
  SELECT * FROM candidates
  WHERE samples = required_samples AND passed = 1 AND score IS NOT NULL
), ranked AS (
  SELECT *, row_number() OVER (
    PARTITION BY run_id ORDER BY score, window, turn, fork
  ) AS final_rank
  FROM passing
), walkback AS (
  SELECT passing.*, row_number() OVER (
    PARTITION BY passing.run_id, passing.advice_id
    ORDER BY passing.window DESC, passing.turn DESC, passing.fork DESC
  ) AS occurrence
  FROM passing JOIN ranked AS final ON final.run_id = passing.run_id AND final.final_rank = 1
  WHERE (passing.window, passing.turn, passing.fork) <= (final.window, final.turn, final.fork)
)
SELECT run_id, advice_id, turn_id, score, window, turn, fork, samples, required_samples, passed,
       row_number() OVER (PARTITION BY run_id ORDER BY window DESC, turn DESC, fork DESC) - 1 AS walkback_position
FROM walkback WHERE occurrence = 1
ORDER BY run_id, window DESC, turn DESC, fork DESC
