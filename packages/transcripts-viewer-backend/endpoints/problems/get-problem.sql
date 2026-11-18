-- Fetch only the selected file, in bounded text chunks (zero-based start).
WITH selected AS (
  SELECT CASE :file
    WHEN 'question.txt' THEN "question.txt"
    WHEN 'input_output.json' THEN "input_output.json"
    WHEN 'solutions.json' THEN "solutions.json"
  END AS content FROM problems WHERE id = :id
)
SELECT substr(content, :start + 1, 32768) AS content,
  length(content) AS total, :start + length(substr(content, :start + 1, 32768)) AS next
FROM selected;
