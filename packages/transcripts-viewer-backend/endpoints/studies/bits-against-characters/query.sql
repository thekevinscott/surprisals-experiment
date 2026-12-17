WITH units AS MATERIALIZED (
  SELECT p.run_id, p.problem_id AS problem, t.id, length(a.content) AS length, a.score AS bits,
    CAST(floor(2 * log2(nullif(length(a.content), 0))) AS INTEGER) AS bin,
    a.score / nullif(length(a.content), 0) AS bits_per_character
  FROM params p JOIN windows w ON w.run_id = p.run_id
  JOIN forks f ON f.window_id = w.id JOIN turns t ON t.fork_id = f.id
  JOIN turn_advice ta ON ta.turn_id = t.id JOIN advices a ON a.id = ta.advice_id
  WHERE p."cap-strategy" = 'surprisal' AND a.score IS NOT NULL
), scopes AS (
  SELECT run_id, problem, length, bits FROM units
  UNION ALL SELECT NULL, NULL, length, bits FROM units
), ranks AS (
  SELECT run_id, problem,
    rank() OVER (PARTITION BY run_id ORDER BY length) + (count(*) OVER (PARTITION BY run_id, length)-1)/2.0 AS x,
    rank() OVER (PARTITION BY run_id ORDER BY bits) + (count(*) OVER (PARTITION BY run_id, bits)-1)/2.0 AS y
  FROM scopes
), correlations AS MATERIALIZED (
  SELECT run_id, problem, count(*) AS turns,
    (avg(x*y)-avg(x)*avg(y)) / nullif(sqrt((avg(x*x)-avg(x)*avg(x))*(avg(y*y)-avg(y)*avg(y))),0) AS rho
  FROM ranks GROUP BY run_id
), ordered_correlations AS (
  SELECT rho, row_number() OVER (ORDER BY rho) AS rank, count(*) OVER () AS n
  FROM correlations WHERE run_id IS NOT NULL AND rho IS NOT NULL
), band_values AS (
  SELECT bin, 'bits' AS metric, bits AS value FROM units WHERE bin IS NOT NULL
  UNION ALL SELECT bin, 'bits_per_character', bits_per_character FROM units WHERE bin IS NOT NULL
), ordered_values AS (
  SELECT bin, metric, value, row_number() OVER (PARTITION BY bin, metric ORDER BY value)-1 AS rank,
    count(*) OVER (PARTITION BY bin, metric) AS n FROM band_values
), quantiles AS (
  SELECT bin, metric, q, max(n) AS turns,
    sum(value * CASE WHEN q*(n-1) = rank THEN 1 ELSE 1-abs(rank-q*(n-1)) END) AS value
  FROM ordered_values JOIN (SELECT 0.25 AS q UNION ALL SELECT 0.5 UNION ALL SELECT 0.75)
  ON rank IN (floor(q*(n-1)),ceil(q*(n-1))) GROUP BY bin, metric, q
), bands AS (
  SELECT bin, max(turns) AS turns, pow(2,bin/2.0) AS lower_length, pow(2,(bin+1)/2.0) AS upper_length,
    max(value) FILTER (WHERE metric='bits' AND q=0.5) AS median_bits,
    max(value) FILTER (WHERE metric='bits_per_character' AND q=0.5) AS median_bits_per_character,
    max(value) FILTER (WHERE metric='bits_per_character' AND q=0.25) AS p25_bits_per_character,
    max(value) FILTER (WHERE metric='bits_per_character' AND q=0.75) AS p75_bits_per_character
  FROM quantiles GROUP BY bin ORDER BY bin
)
SELECT json_object(
  'summary', json_object('turns',(SELECT count(*) FROM units),'runs',(SELECT count(DISTINCT run_id) FROM units),
    'pooled_rho',(SELECT rho FROM correlations WHERE run_id IS NULL),
    'median_run_rho',(SELECT avg(rho) FROM ordered_correlations WHERE rank IN ((n+1)/2,(n+2)/2)),
    'min_run_rho',(SELECT min(rho) FROM ordered_correlations),'max_run_rho',(SELECT max(rho) FROM ordered_correlations),
    'undefined_run_correlations',(SELECT count(*) FROM correlations WHERE run_id IS NOT NULL AND rho IS NULL),
    'nonpositive_scatter_turns',(SELECT count(*) FROM units WHERE length<=0 OR bits<=0),
    'empty_advice_turns',(SELECT count(*) FROM units WHERE length=0)),
  'runs',(SELECT json_group_array(json_object('run_id',run_id,'problem',problem,'turns',turns,'rho',rho))
    FROM (SELECT * FROM correlations WHERE run_id IS NOT NULL ORDER BY problem,run_id)),
  'bands',(SELECT json_group_array(json_object('bin',bin,'turns',turns,'lower_length',lower_length,'upper_length',upper_length,
    'median_bits',median_bits,'median_bits_per_character',median_bits_per_character,
    'p25_bits_per_character',p25_bits_per_character,'p75_bits_per_character',p75_bits_per_character)) FROM bands),
  'scatter',(SELECT json_group_array(json_object('length',length,'bits',bits)) FROM units WHERE length>0 AND bits>0)
) AS result;
