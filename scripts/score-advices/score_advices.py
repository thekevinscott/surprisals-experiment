"""Score every advice in a run with the surprisal scorer, beside its recorded score."""

import argparse
import asyncio
import json
import sys
from pathlib import Path

import labnotes
from openai import BadRequestError

from surprisals_experiment.config import SCORER_MODEL
from surprisals_experiment.sdk.advice_measure import AdviceMeasure
from surprisals_experiment.sdk.utils.write import write

RUNS = Path(__file__).resolve().parents[2] / "experiments" / "surprisal" / "runs"
CONCURRENCY = 8


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-run", required=True, help="Run folder name under experiments/surprisal/runs")
    parser.add_argument("--output", type=Path, required=True, help="Directory for summary.json")
    parser.add_argument("--scorer-base-url", help="OpenAI-compatible scorer URL (default: labnotes state)")
    args = parser.parse_args()

    measure = AdviceMeasure(
        "surprisal",
        base_url=args.scorer_base_url or labnotes.get_state().get("base_url"),
        model=SCORER_MODEL,
    )
    advices = sorted((RUNS / args.source_run / "advices").glob("*/advice.txt"))
    counts = {"scored": 0, "skipped": 0, "failed": 0}
    slots = asyncio.Semaphore(CONCURRENCY)
    other_failures = False

    async def score(advice: Path) -> None:
        nonlocal other_failures
        target = advice.parent / "surprisal.json"
        name = advice.parent.name
        if target.exists():
            counts["skipped"] += 1
            print(f"{name} skipped", flush=True)
            return
        try:
            async with slots:
                bits, tokens = await measure.score(advice.read_bytes().decode("utf-8"))
        except Exception as error:
            counts["failed"] += 1
            print(f"{name} failed: {error}", flush=True)
            if isinstance(error, BadRequestError) and "context limit" in str(error):
                write(target, json.dumps({"error": str(error), "scorer_model": SCORER_MODEL}, indent=2) + "\n")
            else:
                other_failures = True
            return
        write(target, json.dumps({"score": bits, "tokens": tokens, "scorer_model": SCORER_MODEL}, indent=2) + "\n")
        counts["scored"] += 1
        print(f"{name} {bits:.1f} bits", flush=True)

    await asyncio.gather(*map(score, advices))
    write(args.output / "summary.json", json.dumps(counts, indent=2) + "\n")
    print(counts, flush=True)
    return 1 if other_failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
