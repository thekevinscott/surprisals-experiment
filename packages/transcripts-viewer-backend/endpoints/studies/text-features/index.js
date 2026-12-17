import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
const sql = await readFile(new URL('./query.sql', import.meta.url), 'utf8')
const groups = [
  {name:'Basics', features:['non_ascii','letters','dictionary','python']},
  {name:'Density', features:['tokens_per_char','zlib_ratio']},
  {name:'About the problem', features:['question_overlap','solution_overlap']},
  {name:'Abbreviation', features:['mean_word_length','no_vowel_words']},
  {name:'Scripts', features:['cjk','greek','math_symbols','other_non_ascii']},
  {name:'Token classes', features:['identifier_chars','digit_chars','operator_chars','whitespace_chars','single_letter_identifiers']},
  {name:'Kind of text', features:['program','code_fragment','prose','other','contest_pointer']},
]
export async function textFeatures(db, directory, mode = 'all') {
  const lines = await readFile(join(directory, 'studies/text-features/features.jsonl'), 'utf8')
  const features = `[${lines.trim().split('\n').filter(Boolean).join(',')}]`
  const [row] = await db.query(sql, {features, short_only: mode === 'short' ? 1 : 0, finals_only: mode.startsWith('finals') ? 1 : 0, finals_points: mode === 'finals-points' ? 1 : 0})
  const result = JSON.parse(row.result)
  return {...result, groups:groups.map(group=>({...group,features:group.features.filter(feature=>result.features.includes(feature))}))}
}
