SELECT summary.*, COUNT(*) FILTER (WHERE phase = 'parallel') OVER () AS fork_count,
  (SELECT json_group_array(json_object('position', position, 'passed', passed) ORDER BY position)
   FROM (
     SELECT turns.position,
       (SELECT COUNT(*) FROM ts WHERE ts.turn_id = turns.id
          AND EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id)
          AND NOT EXISTS (SELECT 1 FROM test_results WHERE t_id = ts.id AND passed = 0)) = settings.t_samples AS passed
     FROM turns JOIN windows ON windows.id = summary.window_id
     JOIN settings ON settings.run_id = windows.run_id
     WHERE turns.fork_id = summary.id
       AND (CASE WHEN turns.position >= settings.fork_turns THEN 'solo' ELSE 'parallel' END) = summary.phase
   )) AS turn_results
FROM fork_phase_summary AS summary
WHERE window_id = ?
ORDER BY position, phase;
