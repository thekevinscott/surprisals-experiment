SELECT t_attempts.id, t_attempts.position, t_attempts.exit_code, t_attempts.timed_out,
  (SELECT COUNT(*) FROM test_results WHERE t_id = :id AND id >= t_attempts.id || '/' AND id < t_attempts.id || '0') AS total_tests,
  (SELECT COUNT(*) FROM test_results WHERE t_id = :id AND id >= t_attempts.id || '/' AND id < t_attempts.id || '0' AND passed = 1) AS passed_tests,
  (SELECT json_group_array(json_object('id', id) ORDER BY id)
    FROM transcripts WHERE id >= t_attempts.id || '/transcripts/'
      AND id < t_attempts.id || '/transcripts0') AS transcripts,
  (SELECT json_group_array(json_object('id', id, 'path', path) ORDER BY path)
    FROM files WHERE attempt_id = t_attempts.id) AS files,
  (SELECT json_group_array(json_object('id', id, 'index', test, 'status', status, 'passed', passed) ORDER BY test)
    FROM test_results WHERE t_id = :id AND id >= t_attempts.id || '/'
      AND id < t_attempts.id || '0') AS tests
FROM t_attempts
WHERE turn_id = :turn_id AND sample = :sample
ORDER BY position;
