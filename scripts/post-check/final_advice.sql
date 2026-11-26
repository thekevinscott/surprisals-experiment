SELECT advices.id, advices.text FROM turn_advice
JOIN advices ON advices.id = turn_advice.advice_id
WHERE turn_advice.turn_id = :turn_id
