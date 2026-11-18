-- Both row bounds are zero-based and inclusive: 0 through 7 selects eight rows.
-- content_start is a zero-based character offset for transporting large records.
-- The client reassembles each original record before rendering it.
SELECT substr(content, :content_start + 1, 32768) AS content,
  position, length(content) AS content_length,
  :content_start + length(substr(content, :content_start + 1, 32768)) AS next
FROM transcript_rows
WHERE transcript_id = :id
  AND position >= :start_inclusive
  AND position <= :end_inclusive
ORDER BY position;
