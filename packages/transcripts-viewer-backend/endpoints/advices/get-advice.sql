SELECT id, content, score, tokens,
  CASE WHEN tokens IS NOT NULL THEN score END AS surprisal
FROM advices
WHERE id = ?;
