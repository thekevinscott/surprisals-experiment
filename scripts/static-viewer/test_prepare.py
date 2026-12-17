import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from prepare import allowed, extract_archive, prepare


class PreparationTest(unittest.TestCase):
    def test_allowlist_and_safe_exact_archive_extraction(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            raw = b'{"role":"system"}\r\n\n{"role":"system"}\n{"incomplete":'
            transcript = 'windows/0/forks/0/u/transcript.jsonl'
            with tarfile.open(root / 'run.tar', 'w') as archive:
                for name, value in [('run/' + transcript, raw), ('run/.env', b'secret'), ('run/irrelevant.txt', b'unrelated')]:
                    member = tarfile.TarInfo(name)
                    member.size = len(value)
                    archive.addfile(member, io.BytesIO(value))
            subprocess.run(['zstd', '-q', str(root / 'run.tar'), '-o', str(root / 'run.tar.zst')], check=True)
            self.assertEqual(extract_archive(root / 'run.tar.zst', root / 'files', 'run'), [transcript])
            self.assertEqual((root / 'files' / transcript).read_bytes(), raw)
            self.assertFalse((root / 'files/.env').exists())
            for name in ['../settings.json', '/run.json', 'windows/0/forks/0/turns/0/ts/0/attempts/0/src/.env']:
                self.assertFalse(allowed(name))

    def test_archive_only_run_cannot_generate_unpublished_build_manifest(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / 'prepared'
            def extract(_archive, target, _run):
                target.mkdir(parents=True)
                for file in ['run.json', 'settings.json']:
                    (target / file).write_text('{}')
                return ['run.json', 'settings.json']
            config = {'dataset': 'owner/bank', 'revision': 'a' * 40, 'runs': [{'experiment': 'surprisal', 'id': 'one'}]}
            with patch('prepare.tree', return_value=[{'path': 'surprisal/runs/one/advices/abc/advice.txt'}]), patch('prepare.download', side_effect=lambda _, path: path.touch()), patch('prepare.extract_archive', side_effect=extract):
                with self.assertRaisesRegex(RuntimeError, 'need publication'):
                    prepare(config, output)
            self.assertFalse((output / 'sources.json').exists())
            plan = json.loads((output / 'upload-plan.json').read_text())
            self.assertEqual(plan['runs'][0]['prefix'], 'viewer-artifacts/' + 'a' * 40 + '/surprisal/one')


    def test_published_archive_is_verified_before_manifest(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / 'prepared'
            def extract(_archive, target, _run):
                target.mkdir(parents=True)
                for file in ['run.json', 'settings.json']:
                    (target / file).write_text('{}')
                return ['run.json', 'settings.json']
            config = {'dataset': 'owner/bank', 'revision': 'a' * 40, 'runs': [{'experiment': 'surprisal', 'id': 'one'}]}
            with patch('prepare.tree', return_value=[]), patch('prepare.download', side_effect=lambda _, path: path.touch()), patch('prepare.extract_archive', side_effect=extract), patch('prepare.verify_remote') as verify:
                prepare(config, output, 'b' * 40)
            self.assertEqual(verify.call_count, 2)
            manifest = json.loads((output / 'sources.json').read_text())
            self.assertEqual(manifest['runs']['one']['run.json'], 'https://huggingface.co/datasets/owner/bank/resolve/' + 'b' * 40 + '/viewer-artifacts/' + 'a' * 40 + '/surprisal/one/run.json')


if __name__ == '__main__':
    unittest.main()
