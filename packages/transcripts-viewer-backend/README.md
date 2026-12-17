# Viewer backend

Install with `pnpm install`. This builds dirsql's TypeScript SDK and native Rust
addon from the GitHub commit in `package.json` → `dirsqlSource.commit` (pinned
from `main`). Git, Rust/Cargo, Node, and pnpm are required. No PyPI or npm dirsql
release is used.

The source checkout and build output live in ignored `.dirsql-source/`;
`node_modules/dirsql` links to its `packages/ts` directory. To update the pin,
change the commit and run `pnpm install` again. Do not edit that checkout: the
install script checks out the pinned revision. Restart the viewer after an
update so its workers load the new native addon.

Run backend checks with `pnpm test`.

The Phase 1 screen is served at `#/studies/screen`. It uses the same persisted
database and request cache as the other pages. This deployment is a snapshot:
new files on disk require refreshing the database and restarting the viewer.

From the repository root, prepare a replacement while the viewer stays up:

```sh
node packages/transcripts-viewer-backend/scripts/refresh-screen.mjs \
  /path/to/experiments /path/to/current-viewer.db /path/to/new-viewer.db
```

The first argument contains `screen/`, `walkback/` (when recorded), and `surprisal/`. DirSQL reads screen
cell metadata, summaries, generation/test files, and original transcript lines.
The script backs up the existing snapshot, including committed WAL changes,
and updates only screen data in that copy; the destination must not exist.
It leaves experiment files and the source
snapshot untouched. Once it reports `Ready`, restart the viewer with
`VIEWER_DB_PATH=/path/to/new-viewer.db` and reopen the page. A restart is needed
to replace cached API responses as well as the database connection.

Screen cells remain separate, including retries and checks of earlier advices.
Missing summaries show RUNNING. Null or incomplete outcome arrays show
UNFINISHED; exactly 20 non-null outcomes pass at 18/20 or more. Tests display
the original `tests.json` for the selected attempt. Screen transcript links
use the existing T transcript renderer. Original post-check samples are excluded.

The Advice table and screen study reuse the same inline graph. It uses its existing `advice-history` rows, in the
same order as the slider, with character lengths added. The shared
`scripts/post-check/successful_advice.sql` and `advice_improvements.sql` define
original sample qualification and the best-so-far chain for both graph and loop.
Screen overlays accept only candidates on that chain and report their walk-back
distance; other recorded screen checks remain in the screen results. Question summaries use the existing nullable advice reference and
question text from problems. Refresh rebuilds only the screen tables in the
replacement snapshot, including this nullable-reference change.

Walk-back loop `summary.json` history entries are also ingested as screen
results, with source ids `walkback/runs/<cell>#history/<index>`. Their original
advice, passed count and outcome array supply chart annotations; the fixed
medium effort follows the loop contract. Existing screen retries remain visible.
No walk-back runs or provider requests are started by the viewer or refresh.

Walk-back summary files are also preserved literally in the existing raw-file
tables. SQL reads their recorded accepted advice, steps_back, and history scores
for the screen page; it does not infer the ended-on advice. Summary documents
are excluded from transcript navigation and the transcript endpoint.
