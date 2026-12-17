# Static Advice viewer

The static build uses the same Vue screens as the local viewer: Dashboard,
Graphs, Advice, Studies, run/window/fork navigation, problem files, T samples,
and transcript modals. The source UI was brought over from the running
`phase2-prep` viewer at `d18b766`. The published snapshot covers the 100 search
runs / 50 problems and the phase-two results present in that viewer database.

The browser needs only static hosting. It reads immutable, revision-pinned
Hugging Face artifacts. Per-run indexes locate individual gzip members inside
binary bundles; HTTP Range requests fetch only the selected response, original
transcript record, code file, or test output. No visitor downloads a run archive
or opens a database. Hash routes such as `#/advice` survive refreshes and work
under a GitHub Pages project path or a custom-domain root.

## Build the published snapshot

`snapshot.json` is the complete public snapshot descriptor, including its pinned
HF revision. A clean public build needs no local experiment files or credentials:

```sh
pnpm -C packages/transcripts-viewer-frontend install --frozen-lockfile
VIEWER_BASE=/surprisals-experiment/ pnpm -C packages/transcripts-viewer-frontend run build:static
cp scripts/static-viewer/snapshot.json packages/transcripts-viewer-frontend/dist/snapshot.json
python3 -m http.server 8080 --directory packages/transcripts-viewer-frontend/dist
```

For a local preview use `VIEWER_BASE=/`; for the custom domain also use `/`.
`pnpm run build` keeps live mode. The static build does not open an SSE
connection or poll for unpublished run changes. Results are frozen at the
snapshot timestamp. “Guess the arm” answers and notes stay in each visitor's
browser; they are not submitted to researchers. Existing personal pilot
responses are excluded from snapshot artifacts.

## Prepare an updated snapshot

Use the persisted database produced by the existing viewer's DirSQL ingestion,
with its associated experiment directory and study inputs. Do not point an
initialization or schema-refresh command at the live database. This exporter
opens it read-only, reuses one connection, and calls the existing API/SQL queries.
It never changes experimental data, scoring semantics, or the live viewer.

```sh
# Use Node 24.14.0, matching the live viewer and CI (including its SQLite version).
pnpm -C packages/transcripts-viewer-backend install --frozen-lockfile
node --max-old-space-size=8192 packages/transcripts-viewer-backend/bin/export-static.js \
  /path/to/experiments/surprisal /path/to/viewer.db /tmp/viewer-snapshot
```

The exporter copies stored transcript record text and source-file content without
reconstructing contexts, deduplicating prompts, or omitting incomplete/blank
records. Each record retains its original order. Unicode chunk boundaries match
the live SQLite API. Test output and all summary data retain the existing SQL
response shapes. Validate the result against the actual live pages and original
source files before publication. `snapshot.json` is written only after every
shard completes. The exporter can resume completed shards in the same output
directory; use a fresh directory if the database or exporter changes.

Publication uses a new content-addressed prefix in the existing public HF bank.
It never replaces or deletes earlier bank files. The maintainer needs an HF write
credential only during this step; no token enters the build or browser:

```sh
uv run scripts/static-viewer/publish-snapshot.py \
  /tmp/viewer-snapshot scripts/static-viewer/snapshot.json
```

The publisher hashes every output and records the committed HF revision in the
descriptor. Verify remote byte ranges/CORS and browser flows at that revision,
then commit the descriptor. The earlier `prepare.py` / `publish.py` tools remain
available for converting the bank's original mixed direct/archive layout; they
are not used to build the current published viewer.

## GitHub Pages

Choose **GitHub Actions** as the Pages source. Dispatch **Static transcript
viewer** from `main`. It tests both packages, builds static assets, copies the
pinned descriptor, and deploys with `actions/deploy-pages`. Pull requests run
checks but do not publish. Pages' configured custom domain determines whether
the build uses `/` or the repository subpath. A new data snapshot requires an
explicit preparation, publication, descriptor update, and deployment.

```sh
gh workflow run static-viewer.yml --ref main
```
