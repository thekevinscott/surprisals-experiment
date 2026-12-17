# Static transcript viewer

This builds the existing Vue viewer for a static HTTP server, including GitHub
Pages project paths. Fastify and DirSQL run **only during preparation** to generate
the same summaries, graphs, run diagrams and sample responses used by live mode.
The browser loads those JSON snapshots on demand. Original transcript/code files
stay on Hugging Face; visible transcript blocks request byte ranges from pinned
original files. It never downloads a run archive in the browser.

The checked-in `snapshot.json` deliberately selects one publicly downloadable
search run for a reproducible preview, **not the full experiment**. Set its `runs`
array to the search runs you intend to publish. Run IDs must be unique. Phase2's
aggregate invocation layout is not a search run and is rejected when it lacks
`settings.json`; select the banked search runs instead.

## Build and preview

Requires Node 22.12+ (CI uses 24), pnpm, Python 3.12+, and `zstd` for archived runs.
Run from the repository root:

```sh
pnpm -C packages/transcripts-viewer-backend install --frozen-lockfile
pnpm -C packages/transcripts-viewer-frontend install --frozen-lockfile
python3 scripts/static-viewer/prepare.py scripts/static-viewer/snapshot.json /tmp/viewer-bank
VIEWER_BASE=/surprisals-experiment/ pnpm -C packages/transcripts-viewer-frontend run build:static
node packages/transcripts-viewer-backend/bin/export-static.js /tmp/viewer-bank packages/transcripts-viewer-frontend/dist
mkdir -p /tmp/viewer-site/surprisals-experiment
cp -a packages/transcripts-viewer-frontend/dist/. /tmp/viewer-site/surprisals-experiment/
python3 -m http.server 8080 --directory /tmp/viewer-site
```

Open `http://localhost:8080/surprisals-experiment/`. Hash routes, run/window/fork/turn
links, file links and restored modals retain their existing format. Refreshing a
hash deep link needs no server rewrite. `VIEWER_BASE=/` builds for a domain root.
Always build **before** exporting: Vite clears `dist`. Use a new preparation
output directory each time to avoid mixing revisions. Only `dist` is published;
never publish the preparation directory.

The normal `pnpm run build` and `transcripts-viewer /path/to/experiment` retain
live mode. Static mode makes no `/api/events` requests and does not reconnect or
poll. The banner identifies the snapshot time; time/cost estimates are frozen at
that time. A run labeled Open means it was open in the recorded artifacts, not
that this page is following a running process. New local data cannot appear until
banked and republished. To update, select a new full HF commit SHA, prepare again,
build, export and replace the static site as one artifact. Both source and
unpacked-artifact URLs are pinned, never `resolve/main`.

## Mixed bank layout and archives

Preparation checks both `EXPERIMENT/RUN/` and `EXPERIMENT/runs/RUN/`, accepting an
individual-file layout only when it contains `run.json`. Advice-only directories
are not mistaken for full runs. Otherwise it downloads `EXPERIMENT/RUN.tar.zst`
**once at preparation time**, safely extracts an allowlist of viewer artifacts,
and stages their original bytes under:

```
viewer-artifacts/SOURCE_COMMIT/EXPERIMENT/RUN/...
```

Without a published artifact revision, preparation exits with an explicit error,
leaves `upload/` and `upload-plan.json` for review, and does **not** write
`sources.json`. Review that bundle before the following explicit publication
step. It requires a maintainer's HF write credential on the preparation machine;
no credentials are shipped to the browser or needed by visitors.

```sh
# Explicit publication action; does not modify the original bank paths.
uv run scripts/static-viewer/publish.py /tmp/viewer-bank
# Use the printed full commit SHA, and a fresh output directory:
python3 scripts/static-viewer/prepare.py scripts/static-viewer/snapshot.json /tmp/viewer-bank-published \
  --artifact-revision FULL_COMMIT_SHA
```

The publisher verifies the reviewed file hashes, adds only new artifact paths,
refuses to replace differing existing bytes, and uses the parent commit as a
concurrency guard. Preparation then downloads and compares each published
artifact's SHA256 against its original archive member before permitting an
export. Existing bank data is never deleted or overwritten. A failed upload can
be retried: already published identical files are verified and skipped.

Preparation reads only the public pinned bank, never a developer's experiment
folder or `settings.problem_dir`. It ignores environment/dotfiles, git patches,
locks, and unrelated artifacts. Raw originals retain their recorded contents;
inspect the review bundle before publishing it. Problem files are available only
when banked under `problem/{question.txt,input_output.json,solutions.json}`. Missing
files show an error rather than falling back to an unpublished machine path.
Source URLs returning 404 also surface an error without a retry loop.

## GitHub Pages

`.github/workflows/static-viewer.yml` tests both packages and both builds on PRs.
Set Settings → Pages → Source to **GitHub Actions**. A manual run on `main`
prepares the selected public bank and deploys the resulting artifact after tests
and builds pass. PRs only verify code; manual runs on other branches produce an
artifact without deploying. Only the deployment job has Pages write permission,
and it uses the `github-pages` environment's branch protection rules.

```sh
gh workflow run static-viewer.yml --ref main
```

The site is published at `https://thekevinscott.github.io/surprisals-experiment/`.
For an archived selection, publish and verify its unpacked files first and pass
`-f artifact_revision=FULL_COMMIT_SHA` to the manual workflow. The checked-in
selection remains the one-run preview described above.

## Verification

```sh
pnpm -C packages/transcripts-viewer-backend test
pnpm -C packages/transcripts-viewer-frontend test
python3 -m unittest discover -s scripts/static-viewer -v
```

Static export tests exercise real API summaries/sample shapes and reconstruct
source bytes from ranged and whole-file responses, including repeated prompts,
Unicode, CRLF, blank lines and incomplete records. Existing renderer tests compare
displayed lines with the original transcript. Static transport tests cover missing
files, cancellation and the absence of SSE/retry loops. Browser acceptance should
also open a run, fork, T sample, transcript, code file and restored deep link from
the built static site; check network requests for the base prefix, pinned HF
URLs and no runtime `/api` server requests.
