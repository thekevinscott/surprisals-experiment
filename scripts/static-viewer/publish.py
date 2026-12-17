# /// script
# requires-python = ">=3.12"
# dependencies = ["huggingface-hub>=0.34,<2"]
# ///
"""Explicitly publish a reviewed archive bundle, without replacing existing data."""
import argparse
import json
from pathlib import Path
from huggingface_hub import HfApi, CommitOperationAdd
from prepare import digest, tree, raw_url, verify_remote


def publish(directory):
    plan = json.loads((directory / 'upload-plan.json').read_text())
    dataset = plan['dataset']
    api = HfApi()
    revision = api.repo_info(dataset, repo_type='dataset').sha
    for run in plan['runs']:
        prefix = run['prefix']
        expected = f"viewer-artifacts/{plan['sourceRevision']}/"
        if not prefix.startswith(expected) or '..' in prefix.split('/'):
            raise ValueError('Refusing to publish outside the new viewer-artifacts prefix')
        existing = {item['path'] for item in tree(dataset, revision, prefix)}
        operations = []
        for path, sha256 in run['files'].items():
            if path.startswith('/') or '..' in path.split('/'):
                raise ValueError('Invalid bundle path')
            local = directory / 'upload' / prefix / path
            if digest(local) != sha256:
                raise ValueError(f'Bundle changed after preparation: {path}')
            remote = f'{prefix}/{path}'
            if remote in existing:
                verify_remote(raw_url(dataset, revision, remote), local)
            else:
                operations.append(CommitOperationAdd(path_in_repo=remote, path_or_fileobj=local))
        if operations:
            commit = api.create_commit(dataset, repo_type='dataset', operations=operations,
                                       parent_commit=revision,
                                       commit_message=f"Publish original viewer artifacts for {run['run']}")
            revision = commit.oid
        print(f"{run['run']}: {revision}", flush=True)
    print(f'Reprepare with --artifact-revision {revision}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    publish(parser.parse_args().directory)
