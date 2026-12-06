-- Adapt a single source-run database to the viewer's existing source schema.
WITH windows AS (
  SELECT id, position, :run_id AS run_id FROM main.windows
), settings AS (
  SELECT :run_id AS run_id,
    coalesce(content ->> 't_samples', :default_samples) AS t_samples,
    coalesce(content ->> 'fork_turns', :default_fork_turns) AS fork_turns,
    coalesce(content ->> 'window_solo_turns', :default_solo_turns) AS window_solo_turns
  FROM './settings.json'
), advices AS (
  SELECT id, text AS content, score FROM main.advices
), successful_advice AS (
  -- SHARED_SUCCESSFUL_ADVICE
), advice_improvements AS (
  -- SHARED_ADVICE_IMPROVEMENTS
)
SELECT history.run_id, history.advice_id, history.turn,
  -- Match advice-history's JSON number rendering; ranking uses the original score.
  json_extract(json_object('score', history.best_advice), '$.score') AS score,
  length(advices.content) AS chars,
  (SELECT turns.id
    FROM forks JOIN turns ON turns.fork_id = forks.id
    JOIN turn_advice ON turn_advice.turn_id = turns.id
    JOIN successful_advice ON successful_advice.turn_id = turns.id
    WHERE forks.window_id = advice_window.id
      AND turns.position = (history.turn - 1) % (settings.fork_turns + settings.window_solo_turns)
      AND turn_advice.advice_id = history.advice_id
    ORDER BY turns.id LIMIT 1) AS turn_id,
  row_number() OVER (ORDER BY history.turn DESC) - 1 AS walkback_position
FROM advice_improvements AS history
JOIN advices ON advices.id = history.advice_id
JOIN settings ON settings.run_id = history.run_id
JOIN windows AS advice_window ON advice_window.run_id = history.run_id
  AND advice_window.position = (history.turn - 1) / (settings.fork_turns + settings.window_solo_turns)
ORDER BY history.turn DESC
