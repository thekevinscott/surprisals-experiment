WITH anchors AS MATERIALIZED (
  SELECT s.problem, s.run_id, s.turn_id, s.content, length(s.content) AS length,
    c.run_id AS characters_run
  FROM best_advice_per_problem s
  JOIN best_advice_per_problem c ON c.problem = s.problem AND c.strategy = 'characters'
  WHERE s.strategy = 'surprisal' AND s.content IS NOT NULL AND c.content IS NOT NULL
    AND s.problem NOT IN ('0002', '0010', '0064')
), candidates AS (
  SELECT a.problem, w.run_id, t.id AS turn_id, p.content, length(p.content) AS length,
    a.length AS partner_length,
    row_number() OVER (PARTITION BY a.problem ORDER BY abs(length(p.content) - a.length),
      w.position DESC, t.position DESC, f.position DESC, t.id) AS rank
  FROM anchors a
  JOIN windows w ON w.run_id = a.characters_run
  JOIN forks f ON f.window_id = w.id
  JOIN turns t ON t.fork_id = f.id
  JOIN successful_advice p ON p.turn_id = t.id
), matches AS MATERIALIZED (
  SELECT * FROM candidates WHERE rank = 1
)
SELECT a.problem, a.run_id, a.turn_id, a.content AS text, a.length,
  m.length AS partner_length, 'surprisal' AS arm
FROM anchors a JOIN matches m ON m.problem = a.problem
UNION ALL
SELECT problem, run_id, turn_id, content, length, partner_length, 'characters' FROM matches;
