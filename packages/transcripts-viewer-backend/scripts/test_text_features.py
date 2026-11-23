import unittest
from text_features import features


class FeaturesTest(unittest.TestCase):
    def test_unicode_and_dictionary(self):
        result = features('Abc xy 😀 café', {'abc', 'caf'})
        self.assertAlmostEqual(result['non_ascii'], 2 / 13)
        self.assertAlmostEqual(result['letters'], 11 / 13)
        self.assertEqual(result['dictionary'], 1)
        self.assertEqual(result['python'], 0)

    def test_python_gate_and_compile(self):
        for text in ['x = 1', 'print(1)', 'x\n']:
            self.assertEqual(features(text, None)['python'], 1)
        for text in ['hello', 'some prose\nwith = bad syntax', 'x\0=1']:
            self.assertEqual(features(text, None)['python'], 0)

    def test_undefined_denominators_and_absent_dictionary(self):
        self.assertIsNone(features('', set())['non_ascii'])
        self.assertIsNone(features('12 xy', set())['dictionary'])
        self.assertNotIn('dictionary', features('hello', None))


class MoreFeaturesTest(unittest.TestCase):
    def test_density(self):
        import zlib
        class Tokenizer:
            def encode(self, text, add_special_tokens):
                self.assert_special = add_special_tokens
                return type('Encoding', (), {'ids': [1, 2, 3]})()
        result = features('éx', set(), tokenizer=Tokenizer())
        self.assertEqual(result['tokens_per_char'], 1.5)
        self.assertEqual(result['zlib_ratio'], len(zlib.compress('éx'.encode())) / 3)

    def test_overlap_pieces_and_multiplicity(self):
        from text_features import pieces
        self.assertEqual(pieces('A aa_1 2 ab-cd ÉXYZ'), ['aa_1', 'ab', 'cd', 'xyz'])
        r = features('AA aa bb x', set(), {'aa'}, {'bb'})
        self.assertEqual(r['question_overlap'], 2/3)
        self.assertEqual(r['solution_overlap'], 1/3)
        self.assertIsNone(features('x', set(), set(), set())['question_overlap'])

    def test_abbreviation(self):
        r = features('a sky by rhythm xyz 12', set())
        self.assertEqual(r['mean_word_length'], 3)
        self.assertEqual(r['no_vowel_words'], 1)
        self.assertIsNone(features('a', set())['no_vowel_words'])
        self.assertIsNone(features('12', set())['mean_word_length'])

    def test_scripts(self):
        r = features('漢あカ한𠀀α∑→é😀', set())
        self.assertEqual(r['cjk'], .5)
        self.assertEqual(r['greek'], .1)
        self.assertEqual(r['math_symbols'], .2)
        self.assertEqual(r['other_non_ascii'], .2)
        self.assertEqual(features('+', set())['math_symbols'], 1)
        self.assertEqual(features('ー゙𛀂', set())['cjk'], 1)

    def test_lexer(self):
        r = features('a1 _ x 12+=\n', set())
        self.assertEqual(r['identifier_chars'], 4/12)
        self.assertEqual(r['digit_chars'], 2/12)
        self.assertEqual(r['whitespace_chars'], 4/12)
        self.assertEqual(r['operator_chars'], 2/12)
        self.assertEqual(r['single_letter_identifiers'], 1/3)
        self.assertIsNone(features('12', set())['single_letter_identifiers'])
        self.assertEqual(features('a1b2', set())['identifier_chars'], 1)
        self.assertEqual(features('a1b2', set())['single_letter_identifiers'], 0)
        self.assertEqual(features('a1b', set())['single_letter_identifiers'], .5)

    def test_types_order_and_pointer(self):
        for text, words, expected in [('print(1)', set(), 'program'), ('x+=?', set(), 'code_fragment'), ('the cat', {'the','cat'}, 'prose'), ('xyz', set(), 'other')]:
            result = features(text, words)
            self.assertEqual(result[expected], 1)
            self.assertEqual(sum(result[k] for k in ['program','code_fragment','prose','other']), 1)
        for text in ['CF711C', 'Codeforces problem 224A', 'abc089c', 'AtCoder ARC 100', 'LeetCode #12', 'UVA 123']:
            self.assertEqual(features(text, set())['contest_pointer'], 1, text)
        for text in ['CODEFORCES', 'AtCoder March', 'abc', 'xabc123']:
            self.assertEqual(features(text, set())['contest_pointer'], 0, text)

    def test_all_empty_denominators(self):
        r = features('', set())
        for key in ['zlib_ratio','question_overlap','solution_overlap','mean_word_length','no_vowel_words','cjk','greek','math_symbols','other_non_ascii','identifier_chars','digit_chars','operator_chars','whitespace_chars','single_letter_identifiers']:
            self.assertIsNone(r[key], key)


if __name__ == '__main__':
    unittest.main()
