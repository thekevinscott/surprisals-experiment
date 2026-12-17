"""uv run --with tokenizers scripts/text_features.py VIEWER_DB EXPERIMENT_DIRECTORY TOKENIZER_JSON"""
import json
from pathlib import Path
import re
import sqlite3
import sys
import unicodedata
import warnings
import zlib


CONTEST_POINTER = re.compile(r'\b(?:codeforces(?:\s+problem)?|cf|(?:atcoder\s*)?(?:abc|arc|agc)|leetcode|lc|cses|uva|poj)\s*[#:_-]?\s*[0-9]+[a-z]?(?![a-z0-9])', re.I)


def pieces(text):
    return [piece.lower() for piece in re.findall(r'[a-zA-Z0-9_]{2,}', text)]


def script(char):
    name = unicodedata.name(char, '')
    if name.startswith(('CJK ', 'IDEOGRAPHIC ')) or any(part in name for part in ['HIRAGANA', 'KATAKANA', 'HENTAIGANA', 'HANGUL']) or char == '々':
        return 'cjk'
    if 'GREEK' in name:
        return 'greek'
    if unicodedata.category(char) == 'Sm' or 'ARROW' in name:
        return 'math_symbols'
    return 'other_non_ascii' if ord(char) > 127 else None


def features(text, words, question=None, solutions=None, tokenizer=None):
    length = len(text)
    dictionary_pieces = re.findall(r'[a-zA-Z]{3,}', text)
    parses = False
    if any(char in text for char in '\n=(:'):
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                compile(text, '<advice>', 'exec')
            parses = True
        except (SyntaxError, ValueError, OverflowError):
            pass
    result = {
        'non_ascii': sum(ord(c) > 127 for c in text) / length if length else None,
        'letters': sum(c in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ ' for c in text) / length if length else None,
        'python': int(parses),
    }
    dictionary = sum(piece.lower() in words for piece in dictionary_pieces) / len(dictionary_pieces) if words is not None and dictionary_pieces else None
    if words is not None:
        result['dictionary'] = dictionary
    if tokenizer is not None:
        result['tokens_per_char'] = len(tokenizer.encode(text, add_special_tokens=False).ids) / length if length else None
    raw = text.encode('utf-8')
    result['zlib_ratio'] = len(zlib.compress(raw)) / len(raw) if raw else None
    advice_pieces = pieces(text)
    for key, source in [('question_overlap', question), ('solution_overlap', solutions)]:
        result[key] = sum(p in source for p in advice_pieces) / len(advice_pieces) if advice_pieces and source is not None else None
    word_list = re.findall(r'[a-zA-Z]+', text)
    longer = [word for word in word_list if len(word) >= 2]
    result['mean_word_length'] = sum(map(len, word_list)) / len(word_list) if word_list else None
    result['no_vowel_words'] = sum(not re.search('[aeiou]', word, re.I) for word in longer) / len(longer) if longer else None
    scripts = [script(c) for c in text]
    for key in ['cjk', 'greek', 'math_symbols', 'other_non_ascii']:
        result[key] = scripts.count(key) / length if length else None
    counts = dict.fromkeys(['identifier_chars', 'digit_chars', 'operator_chars', 'whitespace_chars'], 0)
    identifiers = []
    for match in re.finditer(r'(?P<identifier>[a-zA-Z_]+[0-9]*)|(?P<digit>[0-9]+)|(?P<whitespace>\s+)|(?P<operator>.)', text, re.DOTALL):
        counts[match.lastgroup + '_chars'] += len(match[0])
        if match.lastgroup == 'identifier':
            identifiers.append(match[0])
    result.update({key: value / length if length else None for key, value in counts.items()})
    result['single_letter_identifiers'] = sum(len(i) == 1 and i.isalpha() for i in identifiers) / len(identifiers) if identifiers else None
    if parses and any(marker in text for marker in ['print(', 'input(', 'return', 'def ']):
        kind = 'program'
    elif result['operator_chars'] is not None and result['operator_chars'] >= .15 and (dictionary is None or dictionary < .7):
        kind = 'code_fragment'
    elif dictionary is not None and dictionary >= .7 and result['letters'] >= .6:
        kind = 'prose'
    else:
        kind = 'other'
    result.update({key: int(key == kind) for key in ['program', 'code_fragment', 'prose', 'other']})
    result['contest_pointer'] = int(bool(CONTEST_POINTER.search(text)))
    return result


def main():
    from tokenizers import Tokenizer
    database, directory, tokenizer_path = sys.argv[1:]
    tokenizer = Tokenizer.from_file(tokenizer_path)
    dictionary = Path('/usr/share/dict/words')
    words = set(dictionary.read_text().lower().splitlines()) if dictionary.exists() else None
    output = Path(directory) / 'studies/text-features/features.jsonl'
    output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with sqlite3.connect(Path(database).resolve().as_uri() + '?mode=ro', uri=True) as db, output.open('w') as target:
        sources = {}
        for problem, question, solutions in db.execute('SELECT id,"question.txt","solutions.json" FROM problems'):
            sources[problem] = (set(pieces(question)) if question is not None else None,
                                set(pieces('\n'.join(json.loads(solutions)))) if solutions is not None else None)
        advice_problems = dict(db.execute('''SELECT DISTINCT ta.advice_id,p.problem_id FROM turn_advice ta
            JOIN turns t ON t.id=ta.turn_id JOIN forks f ON f.id=t.fork_id
            JOIN windows w ON w.id=f.window_id JOIN params p ON p.run_id=w.run_id'''))
        for advice_id, text in db.execute('SELECT id, content FROM advices ORDER BY id'):
            problem = advice_problems.get(advice_id)
            target.write(json.dumps({'id': advice_id, **features(text, words, *sources.get(problem, (None, None)), tokenizer)}, ensure_ascii=False) + '\n')
            count += 1
    print(json.dumps({'advices': count, 'dictionary_found': words is not None, 'tokenizer': tokenizer_path, 'output': str(output)}))


if __name__ == '__main__':
    main()
