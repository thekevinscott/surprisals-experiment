SELECT transcripts.id, COUNT(transcript_rows.position) AS total,
  json_group_array(coalesce(json_extract(transcript_rows.content, '$.role'),
    json_extract(transcript_rows.content, '$.message.role'),
    json_extract(transcript_rows.content, '$.type'), 'record') ORDER BY transcript_rows.position)
    FILTER (WHERE transcript_rows.position IS NOT NULL) AS roles,
  json_group_array(CASE WHEN json_extract(transcript_rows.content, '$.role') = 'assistant'
    AND json_type(transcript_rows.content, '$.reasoning') = 'text'
    AND length(json_extract(transcript_rows.content, '$.reasoning')) > 0 THEN 1 ELSE 0 END
    ORDER BY transcript_rows.position) FILTER (WHERE transcript_rows.position IS NOT NULL) AS has_reasoning
FROM transcripts
LEFT JOIN transcript_rows ON transcript_rows.transcript_id = transcripts.id
WHERE transcripts.id = ?
GROUP BY transcripts.id;
