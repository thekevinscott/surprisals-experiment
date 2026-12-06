SELECT advices.id, advices.text FROM advices
WHERE advices.id = :advice_id
  AND EXISTS (SELECT 1 FROM turn_advice WHERE turn_advice.advice_id = advices.id)
