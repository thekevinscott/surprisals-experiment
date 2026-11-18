SELECT id, test, status, passed,
 substr(stdout, :start + 1, 32768) AS stdout,
 substr(stderr, :start + 1, 32768) AS stderr,
 max(length(stdout), length(stderr)) AS total, :start + 32768 AS next
FROM test_results WHERE id = :id;
