"""uv run scripts/how_chains_compress.py VIEWER_DB EXPERIMENT_DIRECTORY"""
import json
from pathlib import Path
import sqlite3
import sys

CHAIN_SQL = """
WITH chain AS (
  SELECT run_id, turn, advice_id,
    lag(advice_id) OVER (PARTITION BY run_id ORDER BY turn) AS previous_id
  FROM advice_improvements
)
SELECT chain.run_id, chain.turn, chain.previous_id, chain.advice_id,
  previous.content, next.content
FROM chain JOIN advices previous ON previous.id = chain.previous_id
JOIN advices next ON next.id = chain.advice_id
ORDER BY chain.run_id, chain.turn
"""


def lcs_length(previous, next_text):
    # Bit-parallel LCS keeps exact code-point matches practical for long advice.
    masks = {}
    for i, char in enumerate(next_text):
        masks[char] = masks.get(char, 0) | (1 << i)
    row = 0
    for char in previous:
        matches = masks.get(char, 0) | row
        row = matches & ~(matches - ((row << 1) | 1))
    return row.bit_count()


def measures(previous, next_text):
    kept = lcs_length(previous, next_text)
    return {
        'kept_share': kept / len(next_text) if next_text else None,
        'pure_deletion': int(kept == len(next_text)),
        'shrink': len(next_text) / len(previous) if previous else None,
    }


def main():
    database, directory = sys.argv[1:]
    output = Path(directory) / 'studies/how-chains-compress/steps.jsonl'
    output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with sqlite3.connect(Path(database).resolve().as_uri() + '?mode=ro', uri=True) as db, output.open('w') as target:
        for run, turn, previous_id, next_id, previous, next_text in db.execute(CHAIN_SQL):
            target.write(json.dumps({'run_id': run, 'turn': turn, 'previous_id': previous_id,
                                     'advice_id': next_id, **measures(previous, next_text)}) + '\n')
            count += 1
    print(json.dumps({'steps': count, 'output': str(output)}))


if __name__ == '__main__':
    main()
