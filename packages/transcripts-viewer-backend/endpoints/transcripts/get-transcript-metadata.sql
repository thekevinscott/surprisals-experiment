SELECT transcripts.id, COUNT(transcript_rows.position) AS total
FROM transcripts
LEFT JOIN transcript_rows ON transcript_rows.transcript_id = transcripts.id
WHERE transcripts.id = ?
GROUP BY transcripts.id;
