#!/usr/bin/env python3
"""Prepare a pinned public HF bank for the existing viewer (Python 3.12+, zstd).

No authentication or local experiment paths are used. Archived source files are
staged separately for review/upload; a build cannot reference them until verified
at a pinned public artifact revision.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen


PATTERNS = [
    r"(?:run|settings)\.json",
    r"advices/[a-f0-9]+/advice\.(?:txt|json)",
    r"windows/\d+/window\.json",
    r"windows/\d+/forks/\d+/fork\.json",
    r"windows/\d+/forks/\d+/u/transcript\.jsonl",
    r"windows/\d+/forks/\d+/turns/\d+/metadata\.json",
    r"windows/\d+/forks/\d+/turns/\d+/ts/\d+/attempts/\d+/(?:tests|generation)\.json",
    r"windows/\d+/forks/\d+/turns/\d+/ts/\d+/attempts/\d+/transcripts/[^/]+/[^/]+\.jsonl",
    r"windows/\d+/forks/\d+/turns/\d+/ts/\d+/attempts/\d+/src/.+",
    r"aws/(?:instance|launch)\.json",
    r"stderr-[\w.-]+\.txt",
    r"problem/(?:question\.txt|input_output\.json|solutions\.json)",
]


def allowed(path):
    parts = PurePosixPath(path).parts
    return bool(parts) and not path.startswith('/') and all(p not in {'.', '..'} and not p.startswith('.') for p in parts) and bool(re.fullmatch('|'.join(PATTERNS), path))


def raw_url(dataset, revision, path):
    return f'https://huggingface.co/datasets/{dataset}/resolve/{revision}/{quote(path, safe="/")}'


def tree(dataset, revision, prefix):
    url = f'https://huggingface.co/api/datasets/{dataset}/tree/{revision}/{quote(prefix, safe="/")}?recursive=true&limit=1000'
    entries = []
    while url:
        try:
            with urlopen(url) as response:
                entries.extend(json.load(response))
                link = re.search(r'<([^>]+)>; rel="next"', response.headers.get('Link', ''))
                url = link[1] if link else None
        except HTTPError as error:
            if error.code == 404:
                return []
            raise
    return [item for item in entries if item['type'] == 'file']


def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    with urlopen(url) as response, target.open('wb') as output:
        shutil.copyfileobj(response, output)


def extract_archive(archive, target, run):
    """Stream only allowed regular files; never follow archive links or paths."""
    files = []
    with subprocess.Popen(['zstd', '-dc', str(archive)], stdout=subprocess.PIPE) as process:
        with tarfile.open(fileobj=process.stdout, mode='r|') as contents:
            for member in contents:
                # Banks use RUN/...; also support runs/RUN/... and bare contents.
                parts = PurePosixPath(member.name).parts
                if '..' in parts or member.name.startswith('/'):
                    raise ValueError(f'Unsafe archive member: {member.name}')
                if run in parts:
                    parts = parts[parts.index(run) + 1:]
                path = '/'.join(parts)
                if not allowed(path):
                    continue
                if not member.isfile():
                    if member.issym() or member.islnk():
                        raise ValueError(f'Archive link is not a source file: {member.name}')
                    continue
                destination = target / path
                if destination.exists():
                    raise ValueError(f'Duplicate archive member: {path}')
                destination.parent.mkdir(parents=True, exist_ok=True)
                with contents.extractfile(member) as source, destination.open('wb') as output:
                    shutil.copyfileobj(source, output)
                files.append(path)
        if process.wait() != 0:
            raise RuntimeError('zstd decompression failed')
    return files


def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def verify_remote(url, path):
    # Full streaming hash verification during preparation; browsers never do this.
    with urlopen(url) as source:
        actual = hashlib.file_digest(source, 'sha256').hexdigest()
    if actual != digest(path):
        raise ValueError(f'Published source bytes differ: {url}')


def prepare(config, output, artifact_revision=None):
    dataset, revision = config['dataset'], config['revision']
    if not re.fullmatch(r'[\w.-]+/[\w.-]+', dataset) or not re.fullmatch(r'[a-f0-9]{40}', revision):
        raise ValueError('Use a dataset owner/name and a pinned 40-character revision')
    if artifact_revision and not re.fullmatch(r'[a-f0-9]{40}', artifact_revision):
        raise ValueError('Pin the artifact revision to a commit SHA')
    output.mkdir(parents=True, exist_ok=False)
    sources = {'version': 1, 'dataset': dataset, 'revision': revision,
               'created': config.get('created', datetime.now(timezone.utc).isoformat()), 'runs': {}}
    unpublished = []
    for selection in config['runs']:
        experiment, run = selection['experiment'], selection['id']
        if any(not re.fullmatch(r'[\w-]+', part) for part in [experiment, run]):
            raise ValueError('Invalid experiment/run name')
        if run in sources['runs']:
            raise ValueError(f'Duplicate run id: {run}')
        target = output / 'runs' / run
        records = []
        for prefix in [f'{experiment}/{run}', f'{experiment}/runs/{run}']:
            records = tree(dataset, revision, prefix)
            if any(item['path'] == prefix + '/run.json' for item in records):
                break
        else:
            records = []
        with ThreadPoolExecutor(max_workers=8) as pool:
            if records:
                files = {item['path'][len(prefix) + 1:]: raw_url(dataset, revision, item['path'])
                         for item in records if allowed(item['path'][len(prefix) + 1:])}
                list(pool.map(lambda item: download(item[1], target / item[0]), files.items()))
            else:
                archive = output / f'{run}.tar.zst'
                download(raw_url(dataset, revision, f'{experiment}/{run}.tar.zst'), archive)
                paths = extract_archive(archive, target, run)
                archive.unlink()
                prefix = f'viewer-artifacts/{revision}/{experiment}/{run}'
                if artifact_revision:
                    files = {path: raw_url(dataset, artifact_revision, f'{prefix}/{path}') for path in paths}
                    list(pool.map(lambda item: verify_remote(item[1], target / item[0]), files.items()))
                else:
                    files = {}
                    bundle = output / 'upload' / prefix
                    shutil.copytree(target, bundle)
                    unpublished.append({'run': run, 'prefix': prefix, 'files': {path: digest(target / path) for path in paths}})
        if not (target / 'run.json').is_file() or not (target / 'settings.json').is_file():
            raise ValueError(f'Run {run} lacks run.json/settings.json; this viewer requires a search run layout')
        sources['runs'][run] = files
        print(f'{experiment}/{run}: prepared {len(files)} published files', flush=True)
    if unpublished:
        (output / 'upload-plan.json').write_text(json.dumps({'dataset': dataset, 'sourceRevision': revision, 'runs': unpublished}, indent=2) + '\n')
        raise RuntimeError(f'Archive files need publication. Review {output}/upload and upload-plan.json; upload to new prefixes, then rerun with --artifact-revision SHA. No build manifest was written.')
    (output / 'sources.json').write_text(json.dumps(sources, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('config', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--artifact-revision', help='Pinned HF commit containing previously published unpacked archives')
    args = parser.parse_args()
    prepare(json.loads(args.config.read_text()), args.output, args.artifact_revision)
