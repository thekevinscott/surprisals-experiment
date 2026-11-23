"""uv run scripts/text_features.py VIEWER_DB EXPERIMENT_DIRECTORY"""
import json
from pathlib import Path
import re
import sqlite3
import sys
import warnings


def features(text, words):
    length = len(text)
    pieces = re.findall(r"[a-zA-Z]{3,}", text)
    parses = False
    if any(char in text for char in "\n=(:"):
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                compile(text, "<advice>", "exec")
            parses = True
        except (SyntaxError, ValueError, OverflowError):
            pass
    result = {
        "non_ascii": sum(ord(c) > 127 for c in text) / length if length else None,
        "letters": sum(c in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ " for c in text) / length if length else None,
        "python": int(parses),
    }
    if words is not None:
        result["dictionary"] = sum(piece.lower() in words for piece in pieces) / len(pieces) if pieces else None
    return result


def main():
    database, directory = sys.argv[1:]
    dictionary = Path('/usr/share/dict/words')
    words = set(dictionary.read_text().lower().splitlines()) if dictionary.exists() else None
    output = Path(directory) / 'studies/text-features/features.jsonl'
    output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with sqlite3.connect(Path(database).resolve().as_uri() + '?mode=ro', uri=True) as db, output.open('w') as target:
        for advice_id, text in db.execute('SELECT id, content FROM advices ORDER BY id'):
            target.write(json.dumps({'id': advice_id, **features(text, words)}, ensure_ascii=False) + '\n')
            count += 1
    print(json.dumps({'advices': count, 'dictionary_found': words is not None, 'output': str(output)}))


if __name__ == '__main__':
    main()
