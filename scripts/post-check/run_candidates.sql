SELECT :run_id AS run_id, turn_advice.advice_id, evaluated_turns.id AS turn_id,
       score, window, turn, fork, samples, passed,
       coalesce((SELECT content ->> 't_samples' FROM './settings.json'), :default_samples) AS required_samples
FROM evaluated_turns JOIN turn_advice ON turn_advice.turn_id = evaluated_turns.id
