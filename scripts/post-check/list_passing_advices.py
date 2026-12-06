"""List each source run's slider-chain advice IDs in walk-back order, as JSON."""

import argparse
import asyncio
import json
from pathlib import Path

from run_database import ExperimentDatabase
from surprisals_experiment.config import FORK_TURNS, T_SAMPLES, WINDOW_SOLO_TURNS

RUNS = Path(__file__).resolve().parents[2] / "experiments" / "surprisal" / "runs"
SQL = Path(__file__).with_name("run_candidates.sql").read_text()
for name in ("successful_advice", "advice_improvements"):
    SQL = SQL.replace(f"-- SHARED_{name.upper()}", Path(__file__).with_name(f"{name}.sql").read_text())


async def passing_advices(source: Path) -> list[dict]:
    return await ExperimentDatabase(source.resolve()).query(
        SQL, run_id=source.name, default_samples=T_SAMPLES,
        default_fork_turns=FORK_TURNS, default_solo_turns=WINDOW_SOLO_TURNS,
    )


async def advice_chain(source: Path) -> list[dict]:
    """The slider's distinct running-best points, oldest first."""
    return [
        {"hash": Path(row["advice_id"]).name, "turn": row["turn"], "score": row["score"]}
        for row in reversed(await passing_advices(source))
    ]


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=Path, default=RUNS, help="Source runs directory (default: experiments/surprisal/runs)")
    parser.add_argument("--source-run", action="append", help="Run folder name; repeat to select runs (default: all)")
    args = parser.parse_args()
    names = args.source_run if args.source_run is not None else sorted(
        path.name for path in args.runs.iterdir() if (path / "settings.json").is_file()
    )
    result = {}
    for name in names:
        result[name] = [row["advice_id"] for row in await passing_advices(args.runs / name)]
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
