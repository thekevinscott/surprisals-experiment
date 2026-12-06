import {readFile} from 'node:fs/promises'

const [template, successfulAdvice, adviceImprovements] = await Promise.all([
  readFile(new URL('./views.sql', import.meta.url), 'utf8'),
  readFile(new URL('../../../scripts/post-check/successful_advice.sql', import.meta.url), 'utf8'),
  readFile(new URL('../../../scripts/post-check/advice_improvements.sql', import.meta.url), 'utf8'),
])
export const views = template
  .replace('-- SHARED_SUCCESSFUL_ADVICE', successfulAdvice.trim().replace(/;$/, ''))
  .replace('-- SHARED_ADVICE_IMPROVEMENTS', adviceImprovements.trim().replace(/;$/, ''))
