WITH totals AS (
  SELECT json_extract(value, '$.arm') AS arm,
    json_extract(value, '$.guess') AS guess
  FROM json_each(:items)
), groups AS (
  SELECT 'overall' AS arm, count(guess) AS answered,
    coalesce(sum(guess = arm), 0) AS correct FROM totals
  UNION ALL
  SELECT arm, count(guess), coalesce(sum(guess = arm), 0) FROM totals GROUP BY arm
)
SELECT arm, answered, correct, 1.0 * correct / nullif(answered, 0) AS accuracy FROM groups;
