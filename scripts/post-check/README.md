# Post-check selection and walk-back

`walkback.py` screens the Advice slider's distinct running-best chain from its
final point backward, using 20 T samples with medium thinking for each advice.
It first writes `chain.json`, oldest first, as
`[{"hash": "<advice hash>", "turn": <one-based turn>, "score": <chars or bits>}, ...]`.
It accepts the first advice with
at least 18 passes and no null results. If every advice fails, it screens the
original question. A failed question leaves `accepted: null` for analysis to drop
the problem from both arms. Infrastructure failures also leave `accepted: null`,
with null sample results and exit 75; they are unfinished screens, not rejections.

```sh
uv run --project surprisals_experiment python scripts/post-check/walkback.py \
  --source-run SOURCE --effort medium --output CELL_DIR
```

Advice screening reuses `<source>/<advice>/screen/medium/ts/<0..19>`, including
samples from the original screen experiment. Completed tests are skipped. An
interrupted attempt without generation is preserved and a new attempt starts;
generation completed without tests resumes testing. The original generation
timeout/retry policy is retained: exhausted generation timeouts count as failed
samples. Infrastructure errors and null tests return exit 75 for labnotes retry.

The question uses one batch per problem at
`experiments/screen-baseline/problems/<problem>/medium/ts`, with an OS lock at
`medium/screen.lock` while checking and filling the slots. Both arms share those
20 results even if they reach the question simultaneously. This path is separate
from the existing `post-check-baseline` results.

Each screened advice writes `<hash>.json` in `CELL_DIR` (`question.json` for the
question), containing `advice`, exact `text`, `chars`, `passed`, `total`, `rate`,
and `samples`. Each sample records its index, final attempt number, `all_passed`,
`tests_passed`, `tests_total`, and `cases` as pass booleans in the original test
order. When tests did not finish, the test counts are null and `cases` is empty.
The rate is passed samples divided by 20, including for incomplete screens.

After every screened candidate, `summary.json` is atomically written with
`source_run`, `accepted` (relative advice ID, `"question"`, or null), `steps_back`,
and `history`. Each history item has `advice`, `chars`, `passed`, the 20-value
`all_passed` array, and `file` pointing to the detailed JSON. The final is step 0;
the question is the step after the last advice. A null sample stops the loop
before any further candidate is screened. Retrying resumes from the sample
files and rebuilds the cell's history from scratch, including an initial empty
summary before screening. Existing samples for advice outside the corrected
chain remain on disk and are not visited.

The prepared main-checkout `experiments/walkback/experiment.toml` uses the same
100 source runs as `screen`, with medium effort, concurrency 16, two retries and
`continues = true`. Its command points to `.worktrees/phase2-prep`. From the main
checkout, the launch command is:

```sh
uvx --from "git+https://github.com/thekevinscott/labnotes.git#subdirectory=packages/python" labnotes experiments walkback run
```

Only one experiment may write those shared advice screen slots at a time; stop
the original screen experiment before launching walk-back.

Without `--selection`, `post_check.py` keeps the existing behavior: `--input advice`
uses `read_progress` and `final_advice.sql` to select the final passing advice.
`--samples` changes only the fresh sample count, not that original passing criterion.
The live `--samples 20 --folder screen` command needs no new flags.

For different choices per source run, pass one fixed `--selection FILE` alongside
the labnotes source-run matrix. The JSON maps source run folder names to relative
advice IDs or `"question"`:

```json
{
  "source-run-a": "advices/<sha256>",
  "source-run-b": "question"
}
```

Every selected source run must have an entry. Advice IDs must be linked to a turn
in that source run's database. Missing or invalid choices fail before generation;
there is no fallback to the final advice. `--selection` and `--input` are mutually
exclusive. A selected question keeps the existing question summary fields.

Advice samples live at `<source>/<advice>/<folder>/<effort>/ts`. Question samples
live at `experiments/<folder>-baseline/problems/<problem>/<effort>/ts`. The default
folder is `post-check`, preserving the old `post-check-baseline` question path.
For Phase 2, a new folder such as `phase2` avoids reusing old five-sample baselines.
The two efforts have separate sample folders. Question samples retain their
existing per-problem ownership: runs for the same problem, folder and effort
share them. Reusing a folder resumes completed samples rather than drawing a new
batch.

List candidates without generating or testing anything, from the repository root:

```sh
uv run --project surprisals_experiment python scripts/post-check/list_passing_advices.py
```

Use `--runs /path/to/experiments/surprisal/runs` when reading data from another
worktree. Optionally repeat `--source-run NAME` to restrict the output. The JSON shape is
`{"source-run": ["advices/final", "advices/earlier", "..."]}`; an empty list means no
original passing advice. These lists inform the selection file; the helper does
not choose a screen winner or launch screens. `walkback.py` performs that screening
and choice; copy its accepted advice or question into the Phase 2 selection file.

`run_candidates.sql` adapts the run database's source fields to the viewer schema.
`successful_advice.sql` and `advice_improvements.sql` are the same SQL definitions
used by the viewer's existing slider/graph views. A scored turn qualifies only
with exactly the configured number of sample slots and all passing results.
For each sequential turn, the lowest score wins, with source turn ID breaking
ties. Only strict improvements on all previous turns enter the chain. The
helper returns that chain in reverse order, never other passing advice or
repeated points. Character lengths need not be monotonic in the surprisal arm.
