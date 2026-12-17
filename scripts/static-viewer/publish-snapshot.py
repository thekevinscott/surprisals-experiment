# /// script
# requires-python = ">=3.12"
# dependencies = ["huggingface-hub>=0.34,<2"]
# ///
"""Publish a complete immutable viewer snapshot in a new HF prefix."""
import argparse
import hashlib
import json
from pathlib import Path
from huggingface_hub import HfApi


def publish(directory, descriptor):
    snapshot = json.loads((directory / 'snapshot.json').read_text())
    files = ['snapshot.json'] + [f'{name}.{extension}' for name in snapshot['shards'] for extension in ['bin', 'json.gz']]
    checksums = {}
    for name in files:
        with (directory / name).open('rb') as source:
            checksums[name] = hashlib.file_digest(source, 'sha256').hexdigest()
    fingerprint = hashlib.sha256(json.dumps(checksums, sort_keys=True).encode()).hexdigest()
    prefix = f'viewer-snapshots/{fingerprint}'
    api = HfApi()
    dataset = 'thekevinscott/surprisals-experiment-runs'
    revision = api.repo_info(dataset, repo_type='dataset').sha
    existing = api.get_paths_info(dataset, [prefix], repo_type='dataset', revision=revision)
    if existing:
        raise ValueError(f'Snapshot prefix already exists; inspect and reuse it: {prefix}')
    (directory / 'checksums.json').write_text(json.dumps(checksums, indent=2) + '\n')
    result = api.upload_folder(repo_id=dataset, repo_type='dataset', folder_path=directory,
                              path_in_repo=prefix, allow_patterns=files + ['checksums.json'],
                              parent_commit=revision,
                              commit_message='Publish complete Advice viewer snapshot with lazy original records')
    descriptor.write_text(json.dumps({**snapshot,
        'base': f'https://huggingface.co/datasets/{dataset}/resolve/{result.oid}/{prefix}',
        'artifactRevision': result.oid, 'fingerprint': fingerprint,
    }, indent=2) + '\n')
    print(f'Published {len(files)} snapshot files at {result.oid}', flush=True)
    print(f'Descriptor: {descriptor}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('descriptor', type=Path)
    args = parser.parse_args()
    publish(args.directory, args.descriptor)
