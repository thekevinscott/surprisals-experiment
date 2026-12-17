WITH RECURSIVE features AS MATERIALIZED (
  SELECT CAST(json_extract(value,'$.run_id') AS TEXT) AS run_id, json_extract(value,'$.turn') AS turn,
    CAST(json_extract(value,'$.advice_id') AS TEXT) AS advice_id, json_extract(value,'$.previous_id') AS previous_id,
    json_extract(value,'$.kept_share') AS kept_share, json_extract(value,'$.pure_deletion') AS pure_deletion,
    json_extract(value,'$.shrink') AS shrink FROM json_each(:steps)
), units AS MATERIALIZED (
  SELECT f.run_id,f.turn,p.problem_id AS problem,p."cap-strategy" AS arm,
    CAST(floor(2*log2(nullif(length(a.content),0))) AS INTEGER) AS bin,
    f.kept_share,f.pure_deletion,f.shrink
  FROM features f JOIN params p ON p.run_id=f.run_id JOIN advices a ON a.id=f.advice_id
  WHERE p."cap-strategy" IN ('characters','surprisal')
), ranks AS (
  SELECT arm,'kept_share' AS metric,kept_share AS value,
    row_number() OVER (PARTITION BY arm ORDER BY kept_share) AS rank,
    count(*) OVER (PARTITION BY arm) AS n FROM units WHERE kept_share IS NOT NULL
  UNION ALL
  SELECT arm,'shrink',shrink,row_number() OVER (PARTITION BY arm ORDER BY shrink),
    count(*) OVER (PARTITION BY arm) FROM units WHERE shrink IS NOT NULL
), band_ranks AS (
  SELECT arm,bin,'kept_share' AS metric,kept_share AS value,
    row_number() OVER (PARTITION BY arm,bin ORDER BY kept_share) AS rank,
    count(*) OVER (PARTITION BY arm,bin) AS n FROM units WHERE kept_share IS NOT NULL AND bin IS NOT NULL
  UNION ALL
  SELECT arm,bin,'shrink',shrink,row_number() OVER (PARTITION BY arm,bin ORDER BY shrink),
    count(*) OVER (PARTITION BY arm,bin) FROM units WHERE shrink IS NOT NULL AND bin IS NOT NULL
), arms AS (
  SELECT p."cap-strategy" AS arm,count(DISTINCT p.run_id) AS runs FROM params p
  WHERE p."cap-strategy" IN ('characters','surprisal') GROUP BY arm
), pooled AS (
  SELECT arm,bin,count(*) AS steps,avg(pure_deletion) AS pure_deletion,avg(kept_share) AS kept_share,
    (SELECT avg(value) FROM band_ranks r WHERE r.arm=u.arm AND r.bin=u.bin AND metric='kept_share' AND rank IN ((n+1)/2,(n+2)/2)) AS median_kept_share,
    (SELECT avg(value) FROM band_ranks r WHERE r.arm=u.arm AND r.bin=u.bin AND metric='shrink' AND rank IN ((n+1)/2,(n+2)/2)) AS median_shrink
  FROM units u WHERE bin IS NOT NULL GROUP BY arm,bin ORDER BY arm,bin
), means AS (
  SELECT problem,arm,count(*) AS steps,avg(pure_deletion) AS pure_deletion,avg(kept_share) AS kept_share
  FROM units GROUP BY problem,arm
), problems AS MATERIALIZED (
  SELECT p.problem_id AS problem,c.steps AS characters_steps,s.steps AS surprisal_steps,
    c.pure_deletion AS characters_pure_deletion,s.pure_deletion AS surprisal_pure_deletion,
    s.pure_deletion-c.pure_deletion AS pure_deletion_difference,
    c.kept_share AS characters_kept_share,s.kept_share AS surprisal_kept_share,
    s.kept_share-c.kept_share AS kept_share_difference
  FROM (SELECT DISTINCT problem_id FROM params WHERE "cap-strategy" IN ('characters','surprisal')) p
  LEFT JOIN means c ON c.problem=p.problem_id AND c.arm='characters'
  LEFT JOIN means s ON s.problem=p.problem_id AND s.arm='surprisal'
), differences AS (
  SELECT problem,'pure_deletion' AS metric,pure_deletion_difference AS difference FROM problems
  UNION ALL SELECT problem,'kept_share',kept_share_difference FROM problems
), ordered AS (
  SELECT *,row_number() OVER (PARTITION BY metric ORDER BY difference) AS rank,
    count(*) OVER (PARTITION BY metric) AS n FROM differences WHERE difference IS NOT NULL
), totals AS (
  SELECT metric,count(difference) AS problems,avg(difference) AS mean_difference,
    (SELECT avg(difference) FROM ordered o WHERE o.metric=d.metric AND rank IN ((n+1)/2,(n+2)/2)) AS median_difference,
    count(*) FILTER(WHERE difference>0) AS higher_surprisal,count(*) FILTER(WHERE difference<0) AS higher_characters,
    count(*) FILTER(WHERE difference=0) AS ties FROM differences d GROUP BY metric
), binomial(metric,k,probability,n,tail) AS (
  SELECT metric,0,pow(.5,higher_surprisal+higher_characters),higher_surprisal+higher_characters,
    min(higher_surprisal,higher_characters) FROM totals
  UNION ALL SELECT metric,k+1,probability*(n-k)/(k+1),n,tail FROM binomial WHERE k<tail
)
SELECT json_object(
  'empty_next_steps',(SELECT count(*) FROM units WHERE bin IS NULL),
  'arms',(SELECT json_group_array(json_object('arm',arm,'runs',runs,
    'steps',(SELECT count(*) FROM units u WHERE u.arm=a.arm),
    'pure_deletion',(SELECT avg(pure_deletion) FROM units u WHERE u.arm=a.arm),
    'median_kept_share',(SELECT avg(value) FROM ranks r WHERE r.arm=a.arm AND metric='kept_share' AND rank IN ((n+1)/2,(n+2)/2)),
    'median_shrink',(SELECT avg(value) FROM ranks r WHERE r.arm=a.arm AND metric='shrink' AND rank IN ((n+1)/2,(n+2)/2)))) FROM arms a),
  'pooled',(SELECT json_group_array(json_object('arm',arm,'bin',bin,'steps',steps,'pure_deletion',pure_deletion,'kept_share',kept_share,'median_kept_share',median_kept_share,'median_shrink',median_shrink)) FROM pooled),
  'problems',(SELECT json_group_array(json_object('problem',problem,'characters_steps',characters_steps,'surprisal_steps',surprisal_steps,'characters_pure_deletion',characters_pure_deletion,'surprisal_pure_deletion',surprisal_pure_deletion,'pure_deletion_difference',pure_deletion_difference,'characters_kept_share',characters_kept_share,'surprisal_kept_share',surprisal_kept_share,'kept_share_difference',kept_share_difference)) FROM problems),
  'summary',(SELECT json_group_array(json_object('metric',metric,'problems',problems,'mean_difference',mean_difference,'median_difference',median_difference,'higher_surprisal',higher_surprisal,'higher_characters',higher_characters,'ties',ties,'sign_test_p',(SELECT min(1.0,2*sum(probability)) FROM binomial b WHERE b.metric=t.metric))) FROM totals t)
) AS result;
