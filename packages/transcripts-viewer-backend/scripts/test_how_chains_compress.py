import random
import sqlite3
import unittest
from how_chains_compress import CHAIN_SQL, lcs_length, measures


class ChainMeasuresTest(unittest.TestCase):
    def test_definitions(self):
        self.assertEqual(measures('a😀bc', '😀c'), {'kept_share': 1, 'pure_deletion': 1, 'shrink': .5})
        self.assertEqual(measures('abc', 'bax'), {'kept_share': 1/3, 'pure_deletion': 0, 'shrink': 1})
        self.assertEqual(measures('ab', 'abc'), {'kept_share': 2/3, 'pure_deletion': 0, 'shrink': 1.5})
        self.assertEqual(measures('ab', ''), {'kept_share': None, 'pure_deletion': 1, 'shrink': 0})
        self.assertEqual(measures('', 'a'), {'kept_share': 0, 'pure_deletion': 0, 'shrink': None})

    def test_lcs_against_dynamic_programming(self):
        rng = random.Random(71)
        for _ in range(300):
            a = ''.join(rng.choices('ab😀é', k=rng.randrange(20)))
            b = ''.join(rng.choices('ab😀é', k=rng.randrange(20)))
            row = [0] * (len(b) + 1)
            for char in a:
                previous = row[:]
                for j, other in enumerate(b, 1):
                    row[j] = previous[j-1] + 1 if char == other else max(previous[j], row[j-1])
            self.assertEqual(lcs_length(a, b), row[-1])

    def test_canonical_chain_order_and_run_boundaries(self):
        db = sqlite3.connect(':memory:')
        db.executescript("""CREATE TABLE advice_improvements(run_id,turn,advice_id);
          CREATE TABLE advices(id,content);
          INSERT INTO advices VALUES ('a','abc'),('b','ac'),('c','a'),('d','xyz');
          INSERT INTO advice_improvements VALUES ('r',9,'c'),('s',2,'d'),('r',1,'a'),('r',5,'b');""")
        self.assertEqual(db.execute(CHAIN_SQL).fetchall(), [('r',5,'a','b','abc','ac'),('r',9,'b','c','ac','a')])
        db.close()


if __name__ == '__main__':
    unittest.main()
