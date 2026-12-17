SELECT id, substr(content, :start + 1, 32768) AS content,
 length(content) AS total, :start + length(substr(content, :start + 1, 32768)) AS next
FROM files WHERE id = :id;
