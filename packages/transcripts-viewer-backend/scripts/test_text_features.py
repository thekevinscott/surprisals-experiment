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


if __name__ == '__main__':
    unittest.main()
