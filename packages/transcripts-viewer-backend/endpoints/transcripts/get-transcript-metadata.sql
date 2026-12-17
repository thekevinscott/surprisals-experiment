SELECT transcripts.id, COUNT(transcript_rows.position) AS total,
  json_group_array(coalesce(json_extract(transcript_rows.content, '$.role'),
    json_extract(transcript_rows.content, '$.message.role'),
    json_extract(transcript_rows.content, '$.type'), 'record') ORDER BY transcript_rows.position)
    FILTER (WHERE transcript_rows.position IS NOT NULL) AS roles,
  json_group_array(CASE WHEN json_extract(transcript_rows.content, '$.role') = 'assistant'
    AND json_type(transcript_rows.content, '$.reasoning') = 'text'
    AND length(json_extract(transcript_rows.content, '$.reasoning')) > 0 THEN 1 ELSE (
      SELECT COUNT(*) FROM json_each(CASE
        WHEN json_type(transcript_rows.content, '$.message.content') = 'array'
          THEN json_extract(transcript_rows.content, '$.message.content')
        WHEN json_type(transcript_rows.content, '$.content') = 'array'
          THEN json_extract(transcript_rows.content, '$.content')
        ELSE '[]' END) AS part
      WHERE CASE WHEN part.type = 'object' THEN json_extract(part.value, '$.type') END = 'thinking'
    ) END
    ORDER BY transcript_rows.position) FILTER (WHERE transcript_rows.position IS NOT NULL) AS has_reasoning
FROM transcripts
LEFT JOIN transcript_rows ON transcript_rows.transcript_id = transcripts.id
WHERE transcripts.id = ? AND transcripts.id NOT GLOB 'walkback/runs/*/summary.json'
GROUP BY transcripts.id;
