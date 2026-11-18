import {test} from 'node:test'
import assert from 'node:assert/strict'
import {transcriptRowText} from '../src/utils/transcript-row.js'
test('virtual transcript row text preserves repeated prompts, blanks and incomplete records', () => {
  const original = '{ "role": "system", "content": "repeat" }\n\n{ "role": "system", "content": "repeat" }\n{"role":\n'
  const stored = original.split('\n').map(line => {
    try { JSON.parse(line); return line } catch { return JSON.stringify(line) }
  })
  assert.equal(stored.map(transcriptRowText).join('\n'), original)
})
