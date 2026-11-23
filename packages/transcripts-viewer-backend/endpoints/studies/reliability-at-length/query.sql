WITH RECURSIVE paired AS (
  SELECT problem_id AS problem FROM params
  WHERE "cap-strategy" IN ('characters', 'surprisal')
  GROUP BY problem_id HAVING count(DISTINCT "cap-strategy") = 2
), units AS MATERIALIZED (
  SELECT p.problem_id AS problem, p."cap-strategy" AS arm, t.id,
    length(a.content) AS length, CAST(floor(2 * log2(nullif(length(a.content), 0))) AS INTEGER) AS bin,
    count(s.passed) AS samples, coalesce(sum(s.passed), 0) AS passed,
    count(s.turn_id) - count(s.passed) AS null_samples
  FROM paired JOIN params p ON p.problem_id = paired.problem
  JOIN windows w ON w.run_id = p.run_id
  JOIN forks f ON f.window_id = w.id
  JOIN turns t ON t.fork_id = f.id
  JOIN turn_advice ta ON ta.turn_id = t.id
  JOIN advices a ON a.id = ta.advice_id
  LEFT JOIN ts s ON s.turn_id = t.id
  WHERE p."cap-strategy" IN ('characters', 'surprisal')
  GROUP BY t.id
), bins AS MATERIALIZED (
  SELECT problem, arm, bin, count(*) AS turns, sum(samples) AS samples, sum(passed) AS passed,
    1.0 * sum(passed) / nullif(sum(samples), 0) AS rate
  FROM units WHERE bin IS NOT NULL GROUP BY problem, arm, bin
), shared AS (
  SELECT c.problem, c.bin, c.turns AS characters_turns, s.turns AS surprisal_turns,
    c.rate AS characters_rate, s.rate AS surprisal_rate
  FROM bins c JOIN bins s ON s.problem = c.problem AND s.bin = c.bin
  WHERE c.arm = 'characters' AND s.arm = 'surprisal'
), per_problem AS MATERIALIZED (
  SELECT paired.problem, count(shared.bin) AS shared_bins,
    sum(characters_turns) AS characters_turns, sum(surprisal_turns) AS surprisal_turns,
    CASE WHEN count(characters_rate) = count(shared.bin) THEN avg(characters_rate) END AS characters_rate,
    CASE WHEN count(surprisal_rate) = count(shared.bin) THEN avg(surprisal_rate) END AS surprisal_rate,
    CASE WHEN count(characters_rate) = count(shared.bin) AND count(surprisal_rate) = count(shared.bin)
      THEN avg(surprisal_rate - characters_rate) END AS difference
  FROM paired LEFT JOIN shared ON shared.problem = paired.problem GROUP BY paired.problem
), ordered AS (
  SELECT difference, row_number() OVER (ORDER BY difference) AS rank, count(*) OVER () AS n
  FROM per_problem WHERE difference IS NOT NULL
), totals AS (
  SELECT count(*) FILTER (WHERE shared_bins > 0) AS problems,
    avg(difference) AS mean_difference,
    (SELECT avg(difference) FROM ordered WHERE rank IN ((n+1)/2, (n+2)/2)) AS median_difference,
    count(*) FILTER (WHERE difference > 0) AS favour_surprisal,
    count(*) FILTER (WHERE difference < 0) AS favour_characters,
    count(*) FILTER (WHERE difference = 0) AS ties
  FROM per_problem
), binomial(k, probability, n, tail) AS (
  SELECT 0, pow(0.5, favour_surprisal + favour_characters), favour_surprisal + favour_characters,
    min(favour_surprisal, favour_characters) FROM totals
  UNION ALL
  SELECT k+1, probability * (n-k) / (k+1), n, tail FROM binomial WHERE k < tail
), pooled AS (
  SELECT arm, bin, pow(2, bin/2.0) AS lower_length, pow(2, (bin+1)/2.0) AS upper_length,
    sum(turns) AS turns, sum(samples) AS samples, sum(passed) AS passed,
    1.0 * sum(passed) / nullif(sum(samples), 0) AS pass_rate
  FROM bins GROUP BY arm, bin ORDER BY arm, bin
), excluded AS (
  SELECT arm, sum(null_samples) AS null_samples, count(*) FILTER (WHERE length = 0) AS empty_advice_turns
  FROM units GROUP BY arm
)
SELECT json_object(
  'pooled', (SELECT json_group_array(json_object('arm',arm,'bin',bin,'lower_length',lower_length,
    'upper_length',upper_length,'turns',turns,'samples',samples,'passed',passed,'pass_rate',pass_rate)) FROM pooled),
  'problems', (SELECT json_group_array(json_object('problem',problem,'shared_bins',shared_bins,
    'characters_turns',characters_turns,'surprisal_turns',surprisal_turns,'characters_rate',characters_rate,
    'surprisal_rate',surprisal_rate,'difference',difference)) FROM per_problem ORDER BY problem),
  'summary', (SELECT json_object('problems',problems,'mean_difference',mean_difference,'median_difference',median_difference,
    'favour_surprisal',favour_surprisal,'favour_characters',favour_characters,'ties',ties,
    'sign_test_p',(SELECT min(1.0,2*sum(probability)) FROM binomial)) FROM totals),
  'excluded', (SELECT json_group_array(json_object('arm',arm,'null_samples',null_samples,'empty_advice_turns',empty_advice_turns)) FROM excluded)
) AS result;
