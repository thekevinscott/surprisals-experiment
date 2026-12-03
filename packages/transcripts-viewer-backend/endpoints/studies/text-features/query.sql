WITH RECURSIVE features AS MATERIALIZED (
  SELECT CAST(json_extract(value,'$.id') AS TEXT) AS advice_id, value AS features FROM json_each(:features)
), names AS (
  SELECT DISTINCT j.key AS feature FROM features, json_each(features.features) j WHERE j.key <> 'id'
), paired AS (
  SELECT problem_id AS problem FROM params WHERE "cap-strategy" IN ('characters','surprisal')
  GROUP BY problem_id HAVING count(DISTINCT "cap-strategy") = 2
), units AS MATERIALIZED (
  SELECT p.problem_id AS problem, p."cap-strategy" AS arm, t.id, a.id AS advice_id,
    CAST(floor(2 * log2(nullif(length(a.content),0))) AS INTEGER) AS bin, features.features,
    2 * log2(nullif(length(a.content),0)) AS x
  FROM paired JOIN params p ON p.problem_id = paired.problem
  JOIN windows w ON w.run_id = p.run_id JOIN forks f ON f.window_id = w.id
  JOIN turns t ON t.fork_id = f.id JOIN turn_advice ta ON ta.turn_id = t.id
  JOIN advices a ON a.id = ta.advice_id LEFT JOIN features ON features.advice_id = a.id
  WHERE p."cap-strategy" IN ('characters','surprisal') AND :finals_only = 0
  UNION ALL
  SELECT p.problem_id,p."cap-strategy",h.run_id,a.id,
    CAST(floor(2 * log2(nullif(length(a.content),0))) AS INTEGER),features.features,
    2 * log2(nullif(length(a.content),0))
  FROM paired JOIN params p ON p.problem_id = paired.problem
  JOIN advice_improvements h ON h.run_id = p.run_id
  JOIN advices a ON a.id = h.advice_id LEFT JOIN features ON features.advice_id = a.id
  WHERE p."cap-strategy" IN ('characters','surprisal') AND :finals_only = 1
    AND h.turn = (SELECT max(turn) FROM advice_improvements WHERE run_id = h.run_id)
), values_by_turn AS MATERIALIZED (
  SELECT problem,arm,bin,j.key AS feature,j.value AS value,units.id AS unit,x
  FROM units, json_each(units.features) j WHERE j.key <> 'id'
), bins AS MATERIALIZED (
  SELECT problem,arm,bin,feature,count(*) AS turns,count(value) AS measured_turns,avg(value) AS mean
  FROM values_by_turn WHERE bin IS NOT NULL GROUP BY problem,arm,bin,feature
), shared AS (
  SELECT c.problem,c.bin,c.feature,c.mean AS characters_mean,s.mean AS surprisal_mean,
    c.turns AS characters_turns,s.turns AS surprisal_turns
  FROM bins c JOIN bins s ON s.problem=c.problem AND s.feature=c.feature AND (s.bin=c.bin OR :finals_only = 1)
  WHERE c.arm='characters' AND s.arm='surprisal' AND (:short_only = 0 OR c.bin < 10)
), problems AS MATERIALIZED (
  SELECT paired.problem,names.feature,count(shared.bin) AS shared_bins,
    sum(characters_turns) AS characters_turns,sum(surprisal_turns) AS surprisal_turns,
    CASE WHEN count(characters_mean)=count(shared.bin) THEN avg(characters_mean) END AS characters_mean,
    CASE WHEN count(surprisal_mean)=count(shared.bin) THEN avg(surprisal_mean) END AS surprisal_mean,
    CASE WHEN count(characters_mean)=count(shared.bin) AND count(surprisal_mean)=count(shared.bin)
      THEN avg(surprisal_mean-characters_mean) END AS difference
  FROM paired CROSS JOIN names LEFT JOIN shared USING(problem,feature) GROUP BY paired.problem,names.feature
), ordered AS (
  SELECT feature,difference,row_number() OVER (PARTITION BY feature ORDER BY difference) AS rank,
    count(*) OVER (PARTITION BY feature) AS n FROM problems WHERE difference IS NOT NULL
), totals AS MATERIALIZED (
  SELECT feature,count(difference) AS problems,
    count(*) FILTER (WHERE shared_bins > 0) AS shared_problems,
    coalesce(sum(characters_turns),0) AS characters_turns,coalesce(sum(surprisal_turns),0) AS surprisal_turns,avg(difference) AS mean_difference,
    (SELECT avg(difference) FROM ordered o WHERE o.feature=p.feature AND rank IN ((n+1)/2,(n+2)/2)) AS median_difference,
    count(*) FILTER(WHERE difference>0) AS higher_surprisal,
    count(*) FILTER(WHERE difference<0) AS higher_characters,count(*) FILTER(WHERE difference=0) AS ties
  FROM problems p GROUP BY feature
), binomial(feature,k,probability,n,tail) AS (
  SELECT feature,0,pow(.5,higher_surprisal+higher_characters),higher_surprisal+higher_characters,
    min(higher_surprisal,higher_characters) FROM totals
  UNION ALL SELECT feature,k+1,probability*(n-k)/(k+1),n,tail FROM binomial WHERE k<tail
), pooled AS (
  SELECT arm,CASE WHEN :finals_points = 1 THEN min(x) ELSE v.bin END AS bin,feature,
    count(*) AS turns,count(value) AS measured_turns,avg(value) AS mean
  FROM values_by_turn v WHERE v.bin IS NOT NULL
  GROUP BY arm,v.bin,feature,CASE WHEN :finals_points = 1 THEN unit END ORDER BY feature,arm,bin
), chains AS (
  SELECT p.problem_id AS problem,p."cap-strategy" AS arm,h.run_id,h.turn,length(a.content) AS length,
    a.content,f.features
  FROM advice_improvements h JOIN params p ON p.run_id=h.run_id
  JOIN advices a ON a.id=h.advice_id JOIN features f ON f.advice_id=h.advice_id
  WHERE p.problem_id IN ('0002','0010','0064') AND p."cap-strategy" IN ('characters','surprisal')
  ORDER BY p.problem_id,p."cap-strategy",h.run_id,h.turn
)
SELECT json_object(
  'features',(SELECT json_group_array(feature) FROM names),
  'missing_feature_turns',(SELECT count(*) FROM units WHERE features IS NULL),
  'empty_advice_turns',(SELECT count(*) FROM units WHERE bin IS NULL),
  'pooled',(SELECT json_group_array(json_object('arm',arm,'bin',bin,'feature',feature,'turns',turns,'measured_turns',measured_turns,'mean',mean)) FROM pooled),
  'problems',(SELECT json_group_array(json_object('problem',problem,'feature',feature,'shared_bins',shared_bins,'characters_turns',characters_turns,'surprisal_turns',surprisal_turns,'characters_mean',characters_mean,'surprisal_mean',surprisal_mean,'difference',difference)) FROM problems),
  'summary',(SELECT json_group_array(json_object('feature',feature,'problems',problems,'shared_problems',shared_problems,'characters_turns',characters_turns,'surprisal_turns',surprisal_turns,'mean_difference',mean_difference,'median_difference',median_difference,
    'higher_surprisal',higher_surprisal,'higher_characters',higher_characters,'ties',ties,
    'sign_test_p',(SELECT min(1.0,2*sum(probability)) FROM binomial b WHERE b.feature=t.feature))) FROM totals t),
  'chains',(SELECT json_group_array(json_object('problem',problem,'arm',arm,'run_id',run_id,'turn',turn,'length',length,'content',content,'features',json(features))) FROM chains)
) AS result;
