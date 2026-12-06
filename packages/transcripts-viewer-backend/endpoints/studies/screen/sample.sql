SELECT files.attempt AS position,
  max(CASE WHEN kind = 'generation.json' THEN content END) AS generation,
  max(CASE WHEN kind = 'tests.json' THEN content END) AS tests,
  json_group_array(json_object('id', files.id) ORDER BY files.id) FILTER (WHERE kind = 'transcript') AS transcripts
FROM screen_results AS result
JOIN screen_files AS files ON files.advice_id = result.advice_id AND files.effort = result.effort
WHERE result.cell_id = :cell AND files.sample = :sample
GROUP BY files.attempt ORDER BY files.attempt;
